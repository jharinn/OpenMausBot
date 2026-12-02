"""A single-destination Notion MCP tool for a personal OpenMausBot server. Python 3.9+."""
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request
from uuid import UUID


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def notion(path, payload=None):
    token = os.environ.get("HACHI_NOTION_TOKEN")
    if not token:
        raise ValueError("호스트의 HACHI_NOTION_TOKEN을 설정해 주세요.")
    body = json.dumps(payload).encode() if payload is not None else None
    request = Request("https://api.notion.com/v1/" + path, data=body, headers={
        "Authorization": "Bearer " + token, "Notion-Version": "2025-09-03",
        "Content-Type": "application/json",
    })
    with build_opener(NoRedirect()).open(request, timeout=20) as response:
        return json.load(response)


FIELDS = {"request_id": 64, "title": 160, "source_url": 1900, "summary": 1500, "evidence": 400}
TOOL = {
    "name": "save_link_brief",
    "description": "Save a summary and observed evidence in the configured Notion inbox. "
                   "Reuse the original request_id and arguments on retries. Return the verified page URL.",
    "inputSchema": {"type": "object", "additionalProperties": False, "required": list(FIELDS),
                    "properties": {k: {"type": "string", "minLength": 1, "maxLength": n}
                                   for k, n in FIELDS.items()}},
}


def link(value):
    url = urlsplit(value)
    if url.scheme != "https" or not url.hostname or url.username or url.password:
        raise ValueError("공개 HTTPS 원문 링크를 입력해 주세요.")
    if url.hostname in {"instagram.com", "www.instagram.com", "m.instagram.com"}:
        match = re.fullmatch(r"/(reel|p)/([A-Za-z0-9_-]+)/?", url.path)
        if not match:
            raise ValueError("원본 릴스 또는 게시물 링크를 확인해 주세요.")
        return "https://www.instagram.com/" + "/".join(match.groups()) + "/"
    from urllib.parse import parse_qsl
    if url.fragment or any(re.search("token|signature|secret|credential|password|api.?key|^key$|^code$", key, re.I)
                           for key, _ in parse_qsl(url.query, keep_blank_values=True)):
        raise ValueError("인증 정보가 없는 공개 원문 링크를 입력해 주세요.")
    return value


def rich(value):
    return [{"type": "text", "text": {"content": value}}]


def plain(items):
    return "".join(item["plain_text"] for item in items)


def save(args, db, destination, api=notion):
    if (not isinstance(args, dict) or args.keys() != FIELDS.keys()
            or any(not isinstance(v, str) or not v.strip() or len(v) > FIELDS[k] for k, v in args.items())):
        raise ValueError("작업 ID, 제목, 원문 링크, 요약, 실제 확인 범위를 입력해 주세요.")
    key = args["request_id"]
    if not re.fullmatch(r"[a-zA-Z0-9_-]{8,64}", key):
        raise ValueError("작업 ID는 영숫자, 밑줄, 하이픈으로 이루어진 8~64자여야 합니다.")
    destination = str(UUID(destination))
    source = link(args["source_url"])
    title = args["title"].strip()
    blocks = [source, args["summary"].strip(), "확인 범위 · " + args["evidence"].strip(), "Hachi · " + key]
    digest = hashlib.sha256(json.dumps([title, blocks], ensure_ascii=False).encode()).hexdigest()
    db.execute("CREATE TABLE IF NOT EXISTS saves (dest TEXT, key TEXT, digest TEXT, page TEXT, PRIMARY KEY(dest,key))")
    # Claim before the network write. A lost POST response can only lead to a read-only lookup.
    with db:
        inserted = db.execute("INSERT OR IGNORE INTO saves VALUES (?,?,?,NULL)", (destination, key, digest)).rowcount
    old_digest, page = db.execute("SELECT digest,page FROM saves WHERE dest=? AND key=?", (destination, key)).fetchone()
    if old_digest != digest:
        raise ValueError("이 작업 ID에는 다른 내용이 접수되어 있습니다.")
    def read_blocks(page_id):
        result = api("blocks/" + str(UUID(page_id)) + "/children?page_size=100")
        return [plain(b["paragraph"]["rich_text"]) for b in result["results"] if b["type"] == "paragraph"]
    if inserted:
        try:
            result = api("pages", {
                "parent": {"type": "data_source_id", "data_source_id": destination},
                "properties": {"title": {"type": "title", "title": rich(title)}},
                "children": [{"object": "block", "type": "paragraph", "paragraph": {"rich_text": rich(text)}} for text in blocks],
            })
        except HTTPError as e:
            # Notion rejected these requests before creating a page; a corrected connection can retry.
            if e.code in {400, 401, 403, 404, 429}:
                with db:
                    db.execute("DELETE FROM saves WHERE dest=? AND key=? AND page IS NULL", (destination, key))
            raise
        page = str(UUID(result["id"]))
    elif not page:
        candidates = api("data_sources/" + destination + "/query", {
            "filter": {"property": "title", "title": {"equals": title}}, "page_size": 100})
        matches = [p["id"] for p in candidates["results"] if blocks[-1] in read_blocks(p["id"])]
        if len(matches) != 1 or candidates.get("has_more"):
            raise ValueError("저장 여부 미확인. 같은 작업 ID로 다시 조회하거나 수신함을 확인해 주세요.")
        page = matches[0]
    page = str(UUID(page))
    with db:
        db.execute("UPDATE saves SET page=? WHERE dest=? AND key=?", (page, destination, key))
    result = api("pages/" + page)
    props = result["properties"].values()
    actual_title = next((plain(p["title"]) for p in props if p["type"] == "title"), None)
    if (result.get("archived") or result.get("in_trash") or result["parent"].get("data_source_id", "").replace("-", "") != destination.replace("-", "")
            or result["id"].replace("-", "") != page.replace("-", "") or actual_title != title or read_blocks(page)[:4] != blocks):
        raise ValueError("저장된 문서의 위치나 내용이 달라 확인이 필요합니다.")
    return {"status": "verified", "url": result["url"], "request_id": key}


def dispatch(method, params):
    if method == "initialize":
        versions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]
        version = params.get("protocolVersion")
        return {"protocolVersion": version if version in versions else versions[0], "capabilities": {"tools": {}},
                "serverInfo": {"name": "hachi-notion", "version": "1.0.0"}}
    if method == "ping":
        return {}
    if method == "tools/list":
        return {"tools": [TOOL]}
    if method != "tools/call" or params.get("name") != TOOL["name"]:
        raise KeyError("Unknown method or tool")
    try:
        dest = os.environ.get("HACHI_NOTION_DATA_SOURCE_ID")
        if not dest or not os.environ.get("HACHI_NOTION_TOKEN"):
            raise ValueError("Notion 연결 정보와 수신함 데이터 소스 ID를 설정해 주세요.")
        state = Path(os.environ.get("HACHI_STATE_DIR", Path.home() / ".hachi"))
        state.mkdir(mode=0o700, parents=True, exist_ok=True)
        db = sqlite3.connect(state / "notion-receipts.sqlite")
        try:
            result = save(params.get("arguments"), db, dest)
        finally:
            db.close()
        return {"content": [{"type": "text", "text": json.dumps(result, ensure_ascii=False)}]}
    except (ValueError, HTTPError, OSError, KeyError, sqlite3.Error) as e:
        detail = str(e) if isinstance(e, ValueError) else (
            f"Notion HTTP {e.code}" if isinstance(e, HTTPError) else "연결 또는 저장 기록을 확인해 주세요.")
        return {"isError": True, "content": [{"type": "text", "text": detail}]}


if __name__ == "__main__":
    for line in sys.stdin:
        response = {"jsonrpc": "2.0", "id": None}
        try:
            message = json.loads(line)
            if "id" not in message:
                continue
            response["id"] = message["id"]
            response["result"] = dispatch(message["method"], message.get("params", {}))
        except (ValueError, KeyError, TypeError) as e:
            response["error"] = {"code": -32601 if isinstance(e, KeyError) else -32600, "message": "Invalid request or unknown method"}
        print(json.dumps(response, ensure_ascii=False), flush=True)
