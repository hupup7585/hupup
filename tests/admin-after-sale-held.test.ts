import { beforeAll, describe, expect, it, vi } from "vitest";

/* Admin deep audit (Dec 4, 2026): after-sale messages. A promotional text held for quiet hours is sent later by the
   held-texts run, so it counts as sent (no second copy on the next run); a refused text (no consent, opted out) is
   recorded once and the order is not tried again every 3 hours. */
const calls = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  sendSms: async (to: string) => {
    calls.push(to);
    return to.endsWith("201") ? { sent: false, blocked: "quiet_hours" } : { sent: false, blocked: "no_marketing_consent" };
  },
  sendEmail: async () => ({ sent: false, error: "no email" }),
}));

import { eq, like } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { recentAfterSale, runAfterSale } from "@/lib/after-sale";
import { approvedAll } from "./helpers/approved-words";

const wed = new Date("2027-03-03T17:00:00Z");
const set = (k: string, v: unknown) => saveSetting(k as never, v as never, null);
beforeAll(async () => {
  for (const [name, phone] of [["Held", "+18455554201"], ["Refused", "+18455554202"]]) {
    const [c] = await db.insert(schema.customers).values({ name, phone }).returning();
    await db.insert(schema.orders).values({ status: "PICKED_UP", channel: "POS", customerId: c.id, eventDate: "2027-02-27", pickupDate: "2027-02-28", totalCents: 1, paidCents: 1 });
  }
  for (const [k, v] of Object.entries(approvedAll("afterSaleReferral"))) await set(k, v);
  await set("afterSaleReferralOn", true);
  await set("afterSaleReferralChannel", "text");
});

describe("After-sale messages: held and refused texts", () => {
  it("held counts as sent; refused is recorded once; neither is tried again", async () => {
    const r = await runAfterSale(wed);
    expect(r.referral.sent).toBe(1);
    expect(calls).toEqual(["+18455554201", "+18455554202"]);
    const held = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "aftersale.referral"));
    expect(held.map((h) => h.after)).toEqual([expect.objectContaining({ held: true })]);
    const no = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "aftersale.referral_not_sent"));
    expect(no.map((h) => h.after)).toEqual([expect.objectContaining({ refused: ["no_marketing_consent"] })]);
    await runAfterSale(new Date("2027-03-03T20:00:00Z")); // the next 3-hourly run
    expect(calls).toHaveLength(2);
    expect(await db.select().from(schema.auditLog).where(like(schema.auditLog.action, "aftersale.%"))).toHaveLength(2);
  });
  it("the Owner's Last Messages Sent list shows the held one, not the refused one", async () => {
    expect((await recentAfterSale()).map((a) => a.action)).toEqual(["aftersale.referral"]);
  });
});
