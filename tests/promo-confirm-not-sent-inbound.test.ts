import { describe, expect, it, vi } from "vitest";

/* Main's finding, inbound path (Dec 3, 2026): with START/JOIN asking for YES first (startJoinMode "yes_confirm"), a
 * "reply YES" text that was not sent closes its waiting request (canceled, with the reason) and logs it. */
const h = vi.hoisted(() => ({ fail: true }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/sms", async (orig) => {
  const real = await orig<typeof import("@/lib/sms")>();
  return { ...real, sendMessage: async (m: { event?: string }) => (m.event === "promo_confirm_request" && h.fail ? { sent: false, error: "Twilio 30007" } : { sent: true }) };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { clearSettingsCache, saveSetting } from "@/lib/settings";
import { handleInboundSms } from "@/lib/sms-inbound";

let n = 0;
const text = (from: string, body: string) => handleInboundSms({ From: from, To: "+18454157585", Body: body, MessageSid: `SMpc-${++n}` });
const reqs = (phone: string) => db.select().from(schema.smsReenrollRequests).where(eq(schema.smsReenrollRequests.phone, phone));

describe("inbound JOIN with YES first: the YES text was not sent", () => {
  it("the waiting request is closed with the reason and logged; a later JOIN asks again", async () => {
    await saveSetting("startJoinMode" as never, "yes_confirm" as never);
    clearSettingsCache();
    const p = "+18455550711";
    await text(p, "JOIN");
    const rows = await reqs(p);
    expect(rows.map((r) => r.status)).toEqual(["canceled"]);
    expect(rows[0].resolution).toContain("Twilio 30007");
    expect(await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "sms.promo_confirm_not_sent"))).toHaveLength(1);
    h.fail = false;
    await text(p, "JOIN");
    expect((await reqs(p)).map((r) => r.status).sort()).toEqual(["canceled", "pending"]);
  });
});
