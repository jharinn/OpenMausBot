// Android delivers share text as a POST. Only the canonical public post identifier reaches the app.
function instagramPost(input) {
  const text = String(input || "").match(/https:\/\/[^\s<>"]+/i)?.[0];
  if (!text || text.length > 4096) return null;
  try {
    const url = new URL(text);
    if (url.username || url.password || url.port || !["instagram.com", "www.instagram.com", "m.instagram.com"].includes(url.hostname)) return null;
    return /^\/(reel|p)\/([a-zA-Z0-9_-]{1,100})\/?$/.exec(url.pathname);
  } catch {
    return null;
  }
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname !== "/hachi-share/receive" || event.request.method !== "POST") return;
  event.respondWith((async () => {
    const form = await event.request.formData();
    const match = instagramPost(form.get("url")) || instagramPost(form.get("text"));
    const fragment = match ? [crypto.randomUUID(), match[1], match[2]].join("/") : "invalid";
    return Response.redirect(new URL("/#hachi-share=" + fragment, url), 303);
  })());
});

self.addEventListener("push", (event) => {
  const job = event.data?.json();
  if (!job || ![job.bot, job.thread, job.id].every(value => typeof value === "string" && /^[\w-]{1,200}$/.test(value))) return;
  event.waitUntil(self.registration.showNotification("하치 · 예약 알림", {
    body: "예약한 업무를 확인하세요.", icon: "/app-icon-192.png", tag: job.id,
    data: { path: "/#hachi-reminder=" + encodeURIComponent(job.bot) + "/" + encodeURIComponent(job.thread) },
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data?.path;
  if (typeof path === "string" && /^\/#hachi-reminder=[\w-]{1,200}\/[\w-]{1,200}$/.test(path)) {
    event.waitUntil(self.clients.openWindow(path));
  }
});
