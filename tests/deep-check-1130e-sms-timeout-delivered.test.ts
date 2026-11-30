import { beforeEach, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 06:00 A10: a plain text whose hand-off to Twilio timed out (no Twilio error number) was marked
   "failed" for good, even when Twilio took and delivered it; Twilio's later status could not replace it. */
const h = vi.hoisted(() => ({ log: [] as { to: string; body: string; sid: string }[], mode: "taken" as "taken" | "lost" | "nolog", seq: 0 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({
    messages: {
      create: async (p: { to: string; body: string }) => {
        if (h.mode === "taken") h.log.push({ to: p.to, body: p.body, sid: `SMa10x${++h.seq}` });
        throw Object.assign(new Error("socket hang up"), { code: "ETIMEDOUT" });
      },
      list: async (q: { to: string }) => {
        if (h.mode === "nolog") throw new Error("Twilio unreachable");
        return h.log.filter((m) => m.to === q.to).map((m) => ({ sid: m.sid, body: m.body, status: "sent" }));
      },
    },
  }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { sendMessage } from "@/lib/sms";
import { handleSmsStatus } from "@/lib/sms-inbound";

beforeEach(() => {
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  h.log.length = 0;
});
const row = async (id?: number) => (await db.select().from(schema.messages).where(eq(schema.messages.id, id!)))[0];

describe("A10: a timed-out plain text", () => {
  it("Twilio took it: kept as sent with its id, never 'failed'", async () => {
    h.mode = "taken";
    const r = await sendMessage({ to: "+18455550171", body: "Your order 1234 is confirmed.", kind: "system", event: "owner_alert" });
    expect(r.sent).toBe(true);
    const m = await row(r.messageId);
    expect(m.status).toBe("sent");
    expect(m.twilioSid).toMatch(/^SMa10x/);
  });
  it("Twilio's log can't be read: written as a guess that Twilio's own 'delivered' replaces", async () => {
    h.mode = "nolog";
    const r = await sendMessage({ to: "+18455550172", body: "Your order 1235 is confirmed.", kind: "system", event: "owner_alert" });
    expect(r.sent).toBe(false);
    expect((await row(r.messageId)).status).toBe("failed");
    await handleSmsStatus({ MessageSid: "SMa10late", MessageStatus: "delivered" }, r.messageId!);
    const m = await row(r.messageId);
    expect(m.status).toBe("delivered");
    expect(m.errorMessage).toBeNull();
  });
  it("Twilio has no such text: it stays failed (not sent again)", async () => {
    h.mode = "lost";
    const r = await sendMessage({ to: "+18455550173", body: "Your order 1236 is confirmed.", kind: "system", event: "owner_alert" });
    expect(r.sent).toBe(false);
  });
});
