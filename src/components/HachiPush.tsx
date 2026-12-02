import { useEffect, useState } from "react";
import { api } from "@/state/api";
import { openBotThread, useStore } from "@/state/store";

type Status = { publicKey: string; devices: string[]; last: { state: string; at: number } | null };
const path = "/api/hachi/push";
const scope = "/hachi-share/";

export function HachiReminderLink() {
  const { state, dispatch } = useStore();
  useEffect(() => {
    const open = () => {
      const parts = /^#hachi-reminder=([\w-]{1,200})\/([\w-]{1,200})$/.exec(location.hash);
      if (!parts) return;
      const bot = state.bots.find(candidate => candidate.id === parts[1]);
      if (!bot || !(bot.threadId === parts[2] || bot.tasks?.some(task => task.threadId === parts[2]))) return;
      history.replaceState(history.state, "", location.pathname + location.search);
      openBotThread(dispatch, bot, parts[2]!, true);
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [dispatch, state.bots]);
  return null;
}

export function HachiPush() {
  const [status, setStatus] = useState<Status | null>(null);
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!("PushManager" in window) || !("serviceWorker" in navigator)) return;
    let live = true;
    void Promise.all([api<Status>(path), navigator.serviceWorker.getRegistration(scope)]).then(async ([answer, worker]) => {
      const subscription = await worker?.pushManager.getSubscription();
      const digest = subscription && await crypto.subtle.digest("SHA-256", new TextEncoder().encode(subscription.endpoint));
      const id = digest && Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
      if (live) { setStatus(answer); setActive(Boolean(id && answer.devices.includes(id))); }
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  if (!status) return null;
  async function toggle() {
    if (!status || busy) return;
    setBusy(true);
    setError("");
    try {
      if (!active && await Notification.requestPermission() !== "granted") throw new Error("브라우저에서 알림 권한을 허용해 주세요.");
      const worker = await navigator.serviceWorker.getRegistration(scope);
      if (!worker?.active) throw new Error("앱을 다시 열어 알림 서비스를 준비해 주세요.");
      const current = await worker.pushManager.getSubscription();
      const subscription = current ?? await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: status.publicKey });
      try {
        await api(path, { method: active ? "DELETE" : "POST", body: JSON.stringify(subscription) });
      } catch (failure) {
        if (!active) await subscription.unsubscribe();
        throw failure;
      }
      if (active) await subscription.unsubscribe();
      setActive(!active);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "알림 설정을 확인해 주세요.");
    } finally { setBusy(false); }
  }
  return <div className="border-t border-hairline/40 px-3.5 py-2 text-[13px]">
    <button type="button" disabled={busy} onClick={() => void toggle()} className="text-accent underline">
      {active ? "이 기기의 예약 푸시 끄기" : "이 기기에 예약 푸시 받기"}
    </button>
    {status.last && <div className="text-ink-secondary">최근 예약 푸시 · {status.last.state === "accepted" ? "발송 서비스 접수" : status.last.state === "failed" ? "발송 거절" : "발송 여부 미확인"}</div>}
    {error && <div role="status">{error}</div>}
  </div>;
}
