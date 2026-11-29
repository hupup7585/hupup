import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 27, 9:00 AM, P28: a phone card payment on an order that was already paid in full (the customer paid the
   web link while also paying by phone) sent the customer the "paid" text and email again, and the Owner the new paid
   order text, although the Owner's overpaid email says the customer was not sent another notice. Now the customer gets
   nothing new; the Owner gets the overpaid email to refund it. A first payment still sends the paid text. */
const h = vi.hoisted(() => ({ texts: [] as string[], emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async (_to: string, b: string) => (h.texts.push(b), { sent: true }), sendEmail: async (_to: string, s: string) => (h.emails.push(s), { sent: true }) }));

import { db, schema } from "@/lib/db";
import { checkPhonePayTry } from "@/lib/sola-phonepay";

const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
const sola = (ref: string, cents: number) =>
  (async () => new Response(JSON.stringify({ xResult: "S", xReportData: [{ xRefNum: ref, xAmount: (cents / 100).toFixed(2), xEnteredDate: eastern(new Date(Date.now() - 30_000)) }] }))) as unknown as typeof fetch;

async function order(status: "PENDING_PAYMENT" | "CONFIRMED", cents: number, phone: string) {
  const [cu] = await db.insert(schema.customers).values({ name: "Chaya", phone, email: `${phone.slice(-4)}@example.com` }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status, channel: "PHONE", customerId: cu.id, eventDate: "2027-09-14", pickupDate: "2027-09-15", subtotalCents: cents, totalCents: cents, paidCents: status === "CONFIRMED" ? cents : 0, solaRefNum: status === "CONFIRMED" ? "WEB1" : null, holdExpiresAt: status === "CONFIRMED" ? null : new Date(Date.now() + 600_000) })
    .returning();
  const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: `CA${phone.slice(-4)}`, tryNumber: 1, amountCents: cents, startedAt: new Date(Date.now() - 60_000) }).returning();
  return { o, a };
}

describe("deep check 09:00 P28: no second paid notice for a second payment", () => {
  it("already paid in full on the web link, then charged by phone: no paid text or email to the customer, the Owner told", async () => {
    process.env.SOLA_API_KEY = "test";
    process.env.ADMIN_EMAIL = "owner@example.com";
    const { o, a } = await order("CONFIRMED", 28100, "+18455550281");
    h.texts.length = 0;
    h.emails.length = 0;
    expect((await checkPhonePayTry(o.id, a.id, 28100, { fetcher: sola("PH2", 28100), waitMs: 0 })).result).toBe("paid");
    expect(h.texts).toEqual([]);
    expect(h.emails.some((s) => /confirmed/i.test(s) && !/already paid/i.test(s))).toBe(false);
    expect(h.emails.some((s) => /already paid/i.test(s))).toBe(true); // the Owner's overpaid email
  });
  it("a first phone payment still sends the paid text", async () => {
    const { o, a } = await order("PENDING_PAYMENT", 28200, "+18455550282");
    h.texts.length = 0;
    expect((await checkPhonePayTry(o.id, a.id, 28200, { fetcher: sola("PH3", 28200), waitMs: 0 })).result).toBe("paid");
    expect(h.texts.length).toBeGreaterThan(0);
  });
});
