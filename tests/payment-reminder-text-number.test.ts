import { describe, expect, it, vi } from "vitest";

/*
 * Audit (Dec 4, 2026, from Other's audit): the payment reminder text (A45, Off) went to the customer's phone, while
 * every other order text goes to the order's text number when it has one (order.textPhone || customer.phone).
 */
const h = vi.hoisted(() => ({ sms: [] as string[], s: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});
vi.mock("@/lib/notify", () => ({
  sendEmail: async () => ({ sent: true }),
  sendSms: async (to: string) => (h.sms.push(to), { sent: true }),
}));
process.env.AUTH_SECRET = "test-secret-at-least-24-characters-long";

import { db, schema } from "@/lib/db";
import { sendPaymentReminderNow } from "@/lib/payment-reminders";

const at = (iso: string) => new Date(`${iso}T15:00:00Z`);
async function mkOrder(textPhone: string | null) {
  const [c] = await db.insert(schema.customers).values({ name: "Test", phone: "+18455550123", email: "cust@example.com" }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "WEB", customerId: c.id, eventDate: "2027-01-16", pickupDate: "2027-01-16", subtotalCents: 20000, totalCents: 20000, paidCents: 0, textPhone } as never).returning();
  return o;
}

describe("payment reminder text: the order's text number first", () => {
  it("goes to the order's text number when set, else the customer's phone", async () => {
    h.s = { paymentRemindersOn: true, paymentReminderSubject: "Subject {order}", paymentReminderWords: "Words {order} {balance} {date}", paymentReminderTextsOn: true, paymentReminderTextWords: "Balance {balance} due {date}" };
    const a = await mkOrder("+18455550999");
    expect((await sendPaymentReminderNow(a.id, null, at("2027-01-13"))).ok).toBe(true);
    const b = await mkOrder(null);
    expect((await sendPaymentReminderNow(b.id, null, at("2027-01-13"))).ok).toBe(true);
    expect(h.sms).toEqual(["+18455550999", "+18455550123"]);
  });

  it("with the text switch Off (the default), no text is sent", async () => {
    h.sms = [];
    h.s = { paymentRemindersOn: true, paymentReminderSubject: "Subject {order}", paymentReminderWords: "Words {order} {balance} {date}" };
    const o = await mkOrder("+18455550999");
    expect((await sendPaymentReminderNow(o.id, null, at("2027-01-13"))).ok).toBe(true);
    expect(h.sms).toEqual([]);
  });
});
