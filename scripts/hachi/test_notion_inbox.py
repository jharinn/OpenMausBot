import sqlite3
from tempfile import TemporaryDirectory
import unittest
from uuid import uuid4

from notion_inbox import save


class NotionInboxTest(unittest.TestCase):
    def setUp(self):
        self.dest = str(uuid4())
        self.directory = TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.path = self.directory.name + "/receipts.sqlite"
        self.db = sqlite3.connect(self.path)
        self.pages = {}
        self.args = dict(request_id="example-01", title="공개 자료", source_url="https://www.instagram.com/reel/Example/?igsh=test",
                         summary="공개 캡션 요약", evidence="캡션만 확인")
        self.lose_response = False

    def tearDown(self):
        self.db.close()

    def api(self, path, data=None):
        if path == "pages":
            page = str(uuid4())
            self.pages[page] = data
            if self.lose_response:
                raise TimeoutError()
            return {"id": page}
        if path == "data_sources/" + self.dest + "/query":
            return {"results": [{"id": page} for page in self.pages]}
        kind, page = path.split("/")[:2]
        data = self.pages[page]
        if kind == "pages":
            title = data["properties"]["title"]["title"][0]["text"]["content"]
            return {"id": page, "url": "https://notion.so/" + page, "parent": data["parent"],
                    "properties": {"Name": {"type": "title", "title": [{"plain_text": title}]}}}
        self.assertEqual(kind, "blocks")
        return {"results": [{"type": "paragraph", "paragraph": {"rich_text": [
            {"plain_text": b["paragraph"]["rich_text"][0]["text"]["content"]}]}} for b in data["children"]]}

    def submit(self, **overrides):
        return save(dict(self.args, **overrides), self.db, self.dest, self.api)

    def test_clean_source_and_distinct_requests(self):
        first = self.submit()
        self.assertEqual(self.submit(), first)
        self.assertEqual(first["status"], "verified")
        self.assertNotIn("igsh", str(self.pages))
        self.assertNotEqual(self.submit(request_id="example-02")["url"], first["url"])
        self.assertEqual(len(self.pages), 2)

    def test_lost_create_reply_recovers_after_restart(self):
        self.lose_response = True
        with self.assertRaises(TimeoutError):
            self.submit()
        self.db.close()
        self.db = sqlite3.connect(self.path)
        self.assertEqual(self.submit()["status"], "verified")
        self.assertEqual(len(self.pages), 1)

    def test_changed_input_or_moved_page_is_not_verified(self):
        self.submit()
        with self.assertRaises(ValueError):
            self.submit(title="다른 문서")
        next(iter(self.pages.values()))["parent"]["data_source_id"] = str(uuid4())
        with self.assertRaises(ValueError):
            self.submit()
        self.assertEqual(len(self.pages), 1)

    def test_refuses_credentials_before_claim(self):
        with self.assertRaises(ValueError):
            self.submit(source_url="https://example.org/article?access_token=test")
        self.assertFalse(self.pages)
