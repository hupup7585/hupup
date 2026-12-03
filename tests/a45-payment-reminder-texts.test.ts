import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* A45 (Complete Rental System checklist p.24): payment-due reminder texts. Empty text words (today): email only. The
   Owner's own text words: the reminder also goes by text on the same days, to the order's text number, with the same
   fill-ins. Messages only: nothing calls Sola or Stripe. */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string }[], sms: [] as { to: string; body: string; opts: Record<string, unknown> }[], s: {} as Record<string, unknown> }));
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
  sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }),
  sendSms: async (to: string, body: string, opts: Record<string, unknown>) => (h.sms.push({ to, body, opts }), { sent: true }),
}));

process.env.AUTH_SECRET = "test-secret-at-least-24-characters-long";

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { paymentReminders } from "@/lib/payment-reminders";
import { configDef } from "@/lib/config-registry";
import { SETTING_DEFAULTS } from "@/lib/settings";

const SUBJECT = "Test subject {order}";
const WORDS = "Test words: order {order}, {balance} due {date}. {link}";
const APPROVED = { paymentRemindersOn: true, paymentReminderSubject: SUBJECT, paymentReminderWords: WORDS };
// Eastern 10 AM on a weekday (no Shabbos or Yom Tov), so emails go out at once
const at = (iso: string) => new Date(`${iso}T15:00:00Z`);

let fetchSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  h.emails = [];
  h.sms = [];
  h.s = {};
  fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("no network in tests", { status: 500 }));
});
afterEach(() => {
  // never a payment call (Sola or Stripe) or any other network call
  expect(fetchSpy).not.toHaveBeenCalled();
  fetchSpy.mockRestore();
});

async function mkOrder(eventDate: string, o: { email?: string | null; status?: "PENDING_PAYMENT" | "CONFIRMED"; total?: number; paid?: number } = {}) {
  const [c] = await db.insert(schema.customers).values({ name: "Test", phone: "+18455550123", email: o.email === undefined ? "cust@example.com" : o.email }).returning();
  const [row] = await db
    .insert(schema.orders)
    .values({ status: o.status ?? "PENDING_PAYMENT", channel: "WEB", customerId: c.id, eventDate, pickupDate: eventDate, subtotalCents: o.total ?? 20000, totalCents: o.total ?? 20000, paidCents: o.paid ?? 0 })
    .returning();
  return row;
}

describe("A45: payment reminder texts", () => {
  it("empty to start: email only, as today", async () => {
    expect(SETTING_DEFAULTS.paymentReminderTextWords).toBe("");
    expect(configDef("paymentReminderTextWords")?.type).toBe("text");
    h.s = { ...APPROVED };
    await mkOrder("2027-05-19");
    expect((await paymentReminders(at("2027-05-16"))).sent).toBe(1);
    expect(h.emails).toHaveLength(1);
    expect(h.sms).toHaveLength(0);
  });

  it("with the Owner's text words: the same day, to the order's text number, filled in; never twice a day", async () => {
    h.s = { ...APPROVED, paymentReminderTextWords: "Hup Up Attractions: order {order}, {balance} due {date}. {link}" };
    const o = await mkOrder("2027-06-18", { total: 25000, paid: 5000 });
    await db.update(schema.orders).set({ textPhone: "+18455550177" }).where(eq(schema.orders.id, o.id));
    expect((await paymentReminders(at("2027-06-15"))).sent).toBe(1);
    const n = String(1000 + o.id);
    expect(h.sms).toHaveLength(1);
    expect(h.sms[0].to).toBe("+18455550177");
    expect(h.sms[0].body).toMatch(new RegExp(`^Hup Up Attractions: order ${n}, \\$200\\.00 due Friday, June 18, 2027\\. https?://\\S+/pay/${n}\\?t=`));
    expect(h.sms[0].opts).toMatchObject({ kind: "transactional", event: "payment_reminder", orderId: o.id });
    expect((await paymentReminders(at("2027-06-15"))).sent).toBe(0);
    expect(h.sms).toHaveLength(1);
  });

  it("Payment Reminders off: no text either", async () => {
    h.s = { ...APPROVED, paymentRemindersOn: false, paymentReminderTextWords: "Order {order} is due." };
    await mkOrder("2027-07-21");
    expect((await paymentReminders(at("2027-07-18"))).sent).toBe(0);
    expect(h.sms).toHaveLength(0);
  });
});
