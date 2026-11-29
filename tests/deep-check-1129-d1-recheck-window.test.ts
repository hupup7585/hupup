import { describe, expect, it, vi } from "vitest";

/* Deep check 08:58 (money): the pay-link re-check of an unconfirmed phone try (T1 / card not confirmed) runs
   checkPhonePayTry with "now" = the moment the link is opened, hours after the try. The try's Sola window then
   reaches from the try's start to now, so a later, unrelated Sola charge with no invoice (e.g. keyed in Sola's
   virtual terminal) is taken as this try's charge: a different amount is VOIDED, the same amount marks the
   booking PAID with someone else's money. */
const h = vi.hoisted(() => ({ emails: [] as string[], voids: [] as string[], report: [] as Record<string, string>[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }),
  sendSms: async () => ({ sent: true }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { recheckUnconfirmedPhoneTries } from "@/lib/sola-phonepay";

process.env.SOLA_API_KEY = "test";
process.env.ADMIN_EMAIL = "owner@example.com";
const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" }).replace("T", " ");
const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
globalThis.fetch = (async (_u: string, init: { body: string }) => {
  const b = JSON.parse(init.body);
  if (b.xCommand === "cc:void") return h.voids.push(b.xRefNum), new Response(JSON.stringify({ xResult: "A" }));
  return new Response(JSON.stringify({ xResult: "S", xReportData: h.report }));
}) as unknown as typeof fetch;

async function order(total: number, phone: string) {
  const [cu] = await db.insert(schema.customers).values({ name: "Test", phone }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "PENDING_PAYMENT", channel: "PHONE", customerId: cu.id, eventDate: day(20), pickupDate: day(21), subtotalCents: total, totalCents: total, holdExpiresAt: new Date(Date.now() + 10 * 60_000) })
    .returning();
  return o;
}

describe("D1: pay-link re-check window", () => {
  it("a later unrelated Sola charge of another amount is not voided when the link is opened", async () => {
    const o = await order(15000, "+18455550301");
    // phone try 3 hours ago, Sola could not be checked (nothing was really charged)
    await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: "CAw1", amountCents: 15000, startedAt: new Date(Date.now() - 3 * 3600_000), endedAt: new Date(Date.now() - 3 * 3600_000 + 120_000), tryNumber: 1, callerPhone: "+18455550301", result: "check_failed" });
    // 1 hour ago staff keyed a $50 walk-in charge in Sola (no invoice)
    h.report = [{ xRefNum: "VT50", xAmount: "50.00", xEnteredDate: eastern(new Date(Date.now() - 3600_000)), xInvoice: "", xResponseResult: "Approved" }];
    await recheckUnconfirmedPhoneTries([o.id], { waitMs: 0 });
    expect(h.voids).toEqual([]); // before the fix: ["VT50"]
  });
  it("a later unrelated Sola charge of the same amount does not mark this booking paid", async () => {
    h.voids.length = 0;
    const o = await order(12000, "+18455550302");
    await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: "CAw2", amountCents: 12000, startedAt: new Date(Date.now() - 3 * 3600_000), endedAt: new Date(Date.now() - 3 * 3600_000 + 120_000), tryNumber: 1, callerPhone: "+18455550302", result: "check_failed" });
    h.report = [{ xRefNum: "VT120", xAmount: "120.00", xEnteredDate: eastern(new Date(Date.now() - 3600_000)), xInvoice: "", xResponseResult: "Approved" }];
    const found = await recheckUnconfirmedPhoneTries([o.id], { waitMs: 0 });
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(found).toBe(false); // before the fix: true
    expect(after.paidCents).toBe(0); // before the fix: 12000 (someone else's charge)
  });
});

describe("D31: opening the link again does not repeat the Owner email", () => {
  it("an unclear try (two charges of the amount in its time) re-checked on each of three opens: no repeated 'could not be confirmed' email", async () => {
    h.emails.length = 0;
    const o = await order(9000, "+18455550303");
    const start = new Date(Date.now() - 2 * 3600_000);
    await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: "CAw3", amountCents: 9000, startedAt: start, endedAt: new Date(start.getTime() + 120_000), tryNumber: 1, callerPhone: "+18455550303", result: "unclear", unclearRefs: "U1,U2" });
    const at = eastern(new Date(start.getTime() + 60_000));
    h.report = [
      { xRefNum: "U1", xAmount: "90.00", xEnteredDate: at, xInvoice: "", xResponseResult: "Approved" },
      { xRefNum: "U2", xAmount: "90.00", xEnteredDate: at, xInvoice: "", xResponseResult: "Approved" },
    ];
    for (let i = 0; i < 3; i++) await recheckUnconfirmedPhoneTries([o.id], { waitMs: 0 });
    expect(h.emails.filter((e) => /could not be confirmed/.test(e))).toHaveLength(0); // before the fix: 3
  });
});
