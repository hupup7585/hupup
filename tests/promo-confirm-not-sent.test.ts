import { describe, expect, it, vi } from "vitest";

/* Main's finding (Dec 3, 2026): when the YES confirmation text is blocked or fails, the waiting request is closed as
 * "failed" (kept, never deleted) and logged, so the person can ask again; a sent text keeps the 24-hour wait as today. */
const h = vi.hoisted(() => ({ result: { sent: true } as { sent: boolean; error?: string }, texts: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  sendMessage: async (m: { to: string }) => (h.texts.push(m.to), h.result),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requestPromoByCustomer } from "@/lib/sms-reenroll";

const rows = (phone: string) => db.select().from(schema.smsReenrollRequests).where(eq(schema.smsReenrollRequests.phone, phone));

describe("the YES confirmation text was not sent", () => {
  it("sent: the request waits 24 hours as today; asking again is 'already pending'", async () => {
    h.result = { sent: true };
    expect(await requestPromoByCustomer("+18455550701", "test")).toEqual({ sent: true, reason: "pending_created" });
    expect((await rows("+18455550701")).map((r) => r.status)).toEqual(["pending"]);
    expect((await requestPromoByCustomer("+18455550701", "test")).reason).toBe("already_pending");
  });
  it("not sent: the request is closed (canceled, with the reason) and logged, and the person can ask again", async () => {
    h.result = { sent: false, error: "Twilio 21610" };
    expect(await requestPromoByCustomer("+18455550702", "test")).toEqual({ sent: false, reason: "send_failed" });
    const [r] = await rows("+18455550702");
    expect(r).toMatchObject({ status: "canceled" });
    expect(r.resolution).toContain("Twilio 21610");
    expect(await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "sms.promo_confirm_not_sent"))).toHaveLength(1);
    h.result = { sent: true };
    expect(await requestPromoByCustomer("+18455550702", "test")).toEqual({ sent: true, reason: "pending_created" });
    expect((await rows("+18455550702")).map((x) => x.status).sort()).toEqual(["canceled", "pending"]);
  });
});
