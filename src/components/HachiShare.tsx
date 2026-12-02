import { useState } from "react";
import { ConfirmDialog } from "./ConfirmDialog";
import { openBotThread, useStore } from "@/state/store";

import { forgetHachiShare, pendingHachiShare } from "@/lib/hachi-share";

export function HachiShare() {
  const { state, dispatch } = useStore();
  const [share, setShare] = useState(() => pendingHachiShare(location.hash, () => sessionStorage));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  if (!share) return null;
  const matches = state.bots.filter(bot => bot.name === "하치");
  const bot = matches.length === 1 ? matches[0] : undefined;
  const threadId = bot?.mainThreadId || bot?.threadId;
  function close() {
    try { forgetHachiShare(sessionStorage); } catch { /* The URL is cleared below. */ }
    history.replaceState(history.state, "", location.pathname + location.search);
    setShare(null);
  }
  function send() {
    if (!share || !share.url || !bot || !threadId || sending) return;
    setSending(true);
    setError("");
    openBotThread(dispatch, bot, threadId, true);
    dispatch({
      type: "send", botId: bot.id, threadId, sendId: share.id,
      text: ["이 자료를 확인하고 지정한 노션 수신함에 정리해 줘.", share.url, "작업 ID " + share.id].join("\n"),
      onAccepted: close,
      onError: () => { setSending(false); setError("접수를 확인하지 못했어요. 같은 작업으로 다시 시도할 수 있어요."); },
    });
  }
  return <ConfirmDialog open tone="neutral" title="하치에게 공유" cancelLabel="닫기" confirmLabel="정리 맡기기"
    pending={sending} confirmDisabled={!share.url || !threadId}
    body={<>{share.url || "인스타그램 릴스나 게시물의 원본 링크를 공유해 주세요."}
      {share.url && !bot && <span className="block mt-2">준비된 봇 목록에서 이름이 ‘하치’인 비서 한 명을 설정해 주세요.</span>}
      {error && <span role="alert" className="block mt-2">{error}</span>}</>}
    onCancel={() => { if (!sending) close(); }} onConfirm={send} />;
}
