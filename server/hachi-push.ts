import { createHash } from "node:crypto";
import { chmodSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import webpush from "web-push";
import { z } from "zod";
import { PASS, type RouteHandler } from "./routes/pass.ts";

const registration = z.object({
  endpoint: z.string().max(2048).regex(/^https:\/\/fcm\.googleapis\.com\/(?:fcm\/send|wp)\/[A-Za-z0-9_:.-]+$/),
  keys: z.object({ p256dh: z.string().regex(/^[\w-]{87}$/), auth: z.string().regex(/^[\w-]{22}$/) }),
});

export function personalPush(file: string, sessionLive: (id: string) => boolean, send = webpush.sendNotification) {
  const db = new DatabaseSync(file);
  if (file !== ":memory:") chmodSync(file, 0o600);
  db.exec("CREATE TABLE IF NOT EXISTS identity (id INTEGER PRIMARY KEY, public TEXT, private TEXT);" +
    "CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, owner TEXT NOT NULL, subscription TEXT NOT NULL);" +
    "CREATE TABLE IF NOT EXISTS receipts (job TEXT, device TEXT, state TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(job,device))");
  let keys = db.prepare("SELECT public, private FROM identity WHERE id=1").get();
  if (!keys) {
    const fresh = webpush.generateVAPIDKeys();
    db.prepare("INSERT OR IGNORE INTO identity VALUES (1,?,?)").run(fresh.publicKey, fresh.privateKey);
    keys = db.prepare("SELECT public, private FROM identity WHERE id=1").get()!;
  }
  const vapidDetails = { subject: process.env.HACHI_VAPID_SUBJECT || "https://github.com/jharinn/OpenMausBot",
    publicKey: String(keys.public), privateKey: String(keys.private) };
  const route: RouteHandler = async ({ path, method, auth, req, res, json, readBody }) => {
    if (path !== "/api/hachi/push") return PASS;
    if (!auth.scopes.includes("admin")) return json(res, 403, { error: "개인 서버 소유자의 페어링이 필요합니다." });
    const owner = auth.kind === "session" ? auth.session.id : "loopback";
    if (method === "GET") {
      const last = db.prepare("SELECT r.state, r.at FROM receipts r JOIN devices d ON d.id=r.device WHERE owner=? ORDER BY r.at DESC LIMIT 1").get(owner);
      const devices = db.prepare("SELECT id FROM devices WHERE owner=?").all(owner).map(row => row.id);
      return json(res, 200, { publicKey: vapidDetails.publicKey, devices, last: last ?? null });
    }
    if (method !== "POST" && method !== "DELETE") return json(res, 405, { error: "method not allowed" });
    if (!/^application\/json\b/i.test(String(req.headers["content-type"]))) return json(res, 415, { error: "JSON required" });
    const parsed = registration.safeParse(await readBody(req));
    if (!parsed.success) return json(res, 400, { error: "Android Chrome 푸시 구독을 확인해 주세요." });
    const id = createHash("sha256").update(parsed.data.endpoint).digest("hex");
    if (method === "DELETE") db.prepare("DELETE FROM devices WHERE id=? AND owner=?").run(id, owner);
    else db.prepare("INSERT OR REPLACE INTO devices VALUES (?,?,?)").run(id, owner, JSON.stringify(parsed.data));
    return json(res, 200, { ok: true });
  };

  async function due(record: { id: string; botId: string; threadId: string; condition?: string }) {
    if (record.condition) return;
    for (const row of db.prepare("SELECT id,owner,subscription FROM devices").all()) {
      const device = String(row.id);
      if (row.owner !== "loopback" && !sessionLive(String(row.owner))) {
        db.prepare("DELETE FROM devices WHERE id=?").run(device);
        continue;
      }
      // Claim before sending. If the host stops after acceptance, retries cannot ring twice.
      const claim = db.prepare("INSERT OR IGNORE INTO receipts VALUES (?,?,?,?)").run(record.id, device, "unknown", Date.now());
      if (!claim.changes) continue;
      let state = "accepted";
      try {
        await send(JSON.parse(String(row.subscription)), JSON.stringify({ id: record.id, bot: record.botId, thread: record.threadId }),
          { TTL: 3600, urgency: "high", timeout: 10000, vapidDetails });
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        state = status ? "failed" : "unknown";
        if (status === 404 || status === 410) db.prepare("DELETE FROM devices WHERE id=?").run(device);
      }
      db.prepare("UPDATE receipts SET state=?,at=? WHERE job=? AND device=?").run(state, Date.now(), record.id, device);
    }
  }
  return { route, due, close: () => db.close() };
}
