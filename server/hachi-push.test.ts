import { describe, expect, it, vi } from "vitest";
import { personalPush } from "./hachi-push.ts";
import type { RouteContext } from "./routes/pass.ts";

const registration = { endpoint: "https://fcm.googleapis.com/fcm/send/example", keys: { p256dh: "a".repeat(87), auth: "a".repeat(22) } };
const job = { id: "job1", botId: "bot1", threadId: "thread1" };

describe("personal reminder push", () => {
  it("claims each device once, distinguishes acceptance from delivery and skips revoked sessions", async () => {
    const send = vi.fn().mockResolvedValue({});
    let live = true;
    const push = personalPush(":memory:", () => live, send);
    const json = vi.fn();
    const ctx = { path: "/api/hachi/push", method: "POST", auth: { kind: "session", session: { id: "owner" }, scopes: ["admin"] },
      req: { headers: { "content-type": "application/json" } }, readBody: async () => registration, json } as unknown as RouteContext;
    try {
      await push.route(ctx);
      expect(json).toHaveBeenLastCalledWith(undefined, 200, { ok: true });
      await Promise.all([push.due(job), push.due(job)]);
      expect(send).toHaveBeenCalledTimes(1);
      expect(JSON.parse(send.mock.calls[0]![1])).toEqual({ id: "job1", bot: "bot1", thread: "thread1" });
      await push.route({ ...ctx, method: "GET" });
      expect(json.mock.lastCall![2].last.state).toBe("accepted");
      send.mockRejectedValueOnce(new Error("timeout"));
      await push.due({ ...job, id: "job2" });
      await push.due({ ...job, id: "job2" });
      expect(send).toHaveBeenCalledTimes(2);
      live = false;
      await push.due({ ...job, id: "job3" });
      expect(send).toHaveBeenCalledTimes(2);
    } finally { push.close(); }
  });
  it("refuses unrelated destinations and non-owner registrations", async () => {
    const push = personalPush(":memory:", () => true);
    const json = vi.fn();
    const ctx = { path: "/api/hachi/push", method: "POST", auth: { kind: "loopback", scopes: ["admin"] },
      req: { headers: { "content-type": "application/json" } }, readBody: async () => ({ ...registration, endpoint: "https://example.org" }), json } as unknown as RouteContext;
    try {
      await push.route(ctx);
      expect(json.mock.lastCall![1]).toBe(400);
      await push.route({ ...ctx, auth: { kind: "loopback", scopes: ["client"] } });
      expect(json.mock.lastCall![1]).toBe(403);
    } finally { push.close(); }
  });
});
