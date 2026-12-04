import { beforeAll, describe, expect, it, vi } from "vitest";

/* Other deep audit (Dec 4, 2026): review requests (A-20). A customer with two picked-up orders, the first one paused
   (Pause Automatic Messages): the second order still asks once; a customer is never asked twice in one run. */
const calls = vi.hoisted(() => [] as { to: string; orderId: unknown }[]);
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  sendSms: async (to: string, _b: string, o: { orderId?: unknown }) => (calls.push({ to, orderId: o?.orderId }), { sent: true }),
  sendEmail: async () => ({ sent: false }),
}));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { setPaused } from "@/lib/message-pause";
import { runReviewRequests } from "@/lib/review-requests";

const wed = new Date("2027-03-03T17:00:00Z");
const set = (k: string, v: unknown) => saveSetting(k as never, v as never, null);
const ids: number[] = [];
beforeAll(async () => {
  const phone = "+18455554401";
  const [c] = await db.insert(schema.customers).values({ name: "Two orders", phone }).returning();
  await db.insert(schema.smsConsents).values({ customerId: c.id, phone, scope: "transactional", action: "opt_in", source: "keyword" });
  for (const d of ["2027-03-01", "2027-03-02"]) {
    const [o] = await db.insert(schema.orders).values({ status: "PICKED_UP", channel: "POS", customerId: c.id, eventDate: d, pickupDate: "2027-03-02", totalCents: 1, paidCents: 1 }).returning();
    ids.push(o.id);
  }
  await set("reviewAskOn", true);
  await set("reviewWordsDraft", "Thank you! Please review us.");
  await set("reviewWordsApproved", true);
  await set("messagePauseOn", true);
});

describe("Other deep audit: review request with a paused first order", () => {
  it("the paused order is skipped, the other order asks once", async () => {
    await setPaused(ids[0], true, null);
    expect((await runReviewRequests(wed)).sent).toBe(1);
    expect(calls).toEqual([{ to: "+18455554401", orderId: ids[1] }]);
    await runReviewRequests(new Date("2027-03-03T20:00:00Z"));
    expect(calls).toHaveLength(1);
  });
  it("without a pause a customer with two orders is asked once, not once per order", async () => {
    calls.length = 0;
    const phone = "+18455554402";
    const [c] = await db.insert(schema.customers).values({ name: "Two orders, no pause", phone }).returning();
    await db.insert(schema.smsConsents).values({ customerId: c.id, phone, scope: "transactional", action: "opt_in", source: "keyword" });
    for (const d of ["2027-03-01", "2027-03-02"]) await db.insert(schema.orders).values({ status: "PICKED_UP", channel: "POS", customerId: c.id, eventDate: d, pickupDate: "2027-03-02", totalCents: 1, paidCents: 1 });
    expect((await runReviewRequests(new Date("2027-03-03T23:00:00Z"))).sent).toBe(1);
    expect(calls.map((x) => x.to)).toEqual([phone]);
  });
});
