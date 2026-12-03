import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* Payment reminder emails (Website-First specification p7 and p8; Complete Rental System p26 #75-#79). Off to start:
   nothing runs, no button, no line. On with only draft words: nothing is sent. On with Abraham's approved subject and
   words: the balance reminder goes on the chosen days only, at most the chosen number of times by the job, never twice
   the same day, not for an order turned off, not without an email. Messages only: nothing calls Sola or Stripe. */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string }[], s: {} as Record<string, unknown> }));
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
  sendSms: async () => ({ sent: true }),
}));

process.env.AUTH_SECRET = "test-secret-at-least-24-characters-long";

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { paymentReminders, reminderLine, reminderState, sendPaymentReminderNow, setOrderRemindersOff } from "@/lib/payment-reminders";
import { parseReminderDays, reminderSchedule } from "@/lib/payment-reminder-rules";
import { configDef, validateConfig } from "@/lib/config-registry";
import { JOB_LIST } from "@/lib/job-settings";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { DRAFT_WORDS } from "@/lib/draft-words";

const SUBJECT = "Test subject {order}";
const WORDS = "Test words: order {order}, {balance} due {date}. {link}";
const APPROVED = { paymentRemindersOn: true, paymentReminderSubject: SUBJECT, paymentReminderWords: WORDS };
// Eastern 10 AM on a weekday (no Shabbos or Yom Tov), so emails go out at once
const at = (iso: string) => new Date(`${iso}T15:00:00Z`);

let fetchSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  h.emails = [];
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
const reminderRows = async (id: number) => db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.payment_reminder"), eq(schema.auditLog.entityId, String(id))));

describe("payment reminder emails", () => {
  it("are Off by default: the job sends nothing, writes nothing and the order page shows nothing", async () => {
    expect(SETTING_DEFAULTS.paymentRemindersOn).toBe(false);
    expect(SETTING_DEFAULTS.paymentReminderSubject).toBe("");
    expect(SETTING_DEFAULTS.paymentReminderWords).toBe("");
    expect(SETTING_DEFAULTS.paymentReminderSubjectDraft).toBe("");
    expect(SETTING_DEFAULTS.paymentReminderWordsDraft).toBe("");
    const o = await mkOrder("2027-01-16");
    expect(await paymentReminders(at("2027-01-13"))).toEqual({ sent: 0 });
    expect(h.emails).toEqual([]);
    expect(await reminderRows(o.id)).toEqual([]);
    expect(await reminderLine(o, at("2027-01-13"))).toBeNull();
    // even with approved words, Off = nothing
    h.s = { ...APPROVED, paymentRemindersOn: false };
    expect(await paymentReminders(at("2027-01-13"))).toEqual({ sent: 0 });
    expect((await sendPaymentReminderNow(o.id, null, at("2027-01-13"))).ok).toBe(false);
    expect(h.emails).toEqual([]);
  });

  it("On with only draft words sends nothing (a draft never reaches a customer)", async () => {
    const o = await mkOrder("2027-02-16");
    h.s = { paymentRemindersOn: true, paymentReminderSubjectDraft: SUBJECT, paymentReminderWordsDraft: WORDS };
    expect((await paymentReminders(at("2027-02-13"))).sent).toBe(0);
    expect((await sendPaymentReminderNow(o.id, null, at("2027-02-13"))).ok).toBe(false);
    expect(await reminderLine(o, at("2027-02-13"))).toBeNull();
    // a subject without words (or words without a subject) is not enough either
    h.s = { paymentRemindersOn: true, paymentReminderSubject: SUBJECT };
    expect((await paymentReminders(at("2027-02-13"))).sent).toBe(0);
    expect(h.emails).toEqual([]);
  });

  it("On with approved words: sends on the chosen days only, with the words filled in, once a day", async () => {
    h.s = { ...APPROVED };
    const o = await mkOrder("2027-03-19", { total: 25000, paid: 5000 }); // due day = delivery day (deposits off); days 3,1
    expect(reminderSchedule("2027-03-19", h.s)).toEqual(["2027-03-16", "2027-03-18"]);
    expect((await paymentReminders(at("2027-03-15"))).sent).toBe(0);
    expect((await paymentReminders(at("2027-03-16"))).sent).toBe(1);
    expect(h.emails).toHaveLength(1);
    const n = String(1000 + o.id);
    expect(h.emails[0].to).toBe("cust@example.com");
    expect(h.emails[0].subject).toBe(`Test subject ${n}`);
    expect(h.emails[0].text).toContain(`order ${n}, $200.00 due Friday, March 19, 2027.`);
    expect(h.emails[0].text).toMatch(new RegExp(`/pay/${n}\\?t=`)); // the order's own payment link, nothing new
    // the same day again: never twice
    expect((await paymentReminders(at("2027-03-16"))).sent).toBe(0);
    expect((await paymentReminders(new Date("2027-03-16T22:00:00Z"))).sent).toBe(0);
    expect((await paymentReminders(at("2027-03-17"))).sent).toBe(0);
    expect((await paymentReminders(at("2027-03-18"))).sent).toBe(1);
    expect(h.emails).toHaveLength(2);
    const rows = await reminderRows(o.id);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => (r.after as { day: string; charged: boolean }).day)).toEqual(["2027-03-16", "2027-03-18"]);
    expect(rows.every((r) => (r.after as { charged: boolean }).charged === false)).toBe(true);
    // nothing about the order's money or status changed
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect([after.status, after.paidCents, after.totalCents]).toEqual(["PENDING_PAYMENT", 5000, 25000]);
    const line = await reminderLine(after, at("2027-03-18"));
    expect(line?.sent.map((x) => x.day)).toEqual(["2027-03-16", "2027-03-18"]);
    expect(line?.next).toEqual([]);
  });

  it("days after the due day (minus numbers) and on the day (0) work", async () => {
    h.s = { ...APPROVED, paymentReminderDays: "0,-2", paymentReminderMax: "5" };
    await mkOrder("2027-04-06");
    expect((await paymentReminders(at("2027-04-06"))).sent).toBe(1);
    expect((await paymentReminders(at("2027-04-07"))).sent).toBe(0);
    expect((await paymentReminders(at("2027-04-08"))).sent).toBe(1);
  });

  it("honours the most sends per order", async () => {
    h.s = { ...APPROVED, paymentReminderDays: "3,2,1", paymentReminderMax: "2" };
    const o = await mkOrder("2027-05-14");
    expect(await reminderLine(o, at("2027-05-10"))).toMatchObject({ next: ["2027-05-11", "2027-05-12"], max: 2 });
    for (const d of ["2027-05-11", "2027-05-12", "2027-05-13"]) await paymentReminders(at(d));
    expect(await reminderRows(o.id)).toHaveLength(2);
  });

  it("not for an order turned off, with no email, nothing due, or cancelled", async () => {
    h.s = { ...APPROVED };
    const off = await mkOrder("2027-06-11");
    await setOrderRemindersOff(off.id, true, null);
    expect((await reminderState(off.id)).off).toBe(true);
    const noEmail = await mkOrder("2027-06-11", { email: null });
    const badEmail = await mkOrder("2027-06-11", { email: "not an email" });
    const paid = await mkOrder("2027-06-11", { total: 10000, paid: 10000 });
    const [cancelled] = await db.update(schema.orders).set({ status: "CANCELLED" }).where(eq(schema.orders.id, (await mkOrder("2027-06-11")).id)).returning();
    const ok = await mkOrder("2027-06-11");
    expect((await paymentReminders(at("2027-06-08"))).sent).toBe(1);
    expect(h.emails).toHaveLength(1);
    for (const o of [off, noEmail, badEmail, paid, cancelled]) expect(await reminderRows(o.id)).toEqual([]);
    expect(await reminderRows(ok.id)).toHaveLength(1);
    const line = await reminderLine(off, at("2027-06-08"));
    expect(line).toMatchObject({ off: true, next: [] });
    // turned on again: the next day in the schedule goes out
    await setOrderRemindersOff(off.id, false, null);
    expect((await paymentReminders(at("2027-06-10"))).sent).toBe(2);
  });

  it("a confirmed order with a balance: no payment link that cannot be used", async () => {
    h.s = { ...APPROVED };
    const conf = await mkOrder("2027-07-09", { status: "CONFIRMED", total: 20000, paid: 10000 });
    expect((await paymentReminders(at("2027-07-06"))).sent).toBe(0);
    expect((await sendPaymentReminderNow(conf.id, null, at("2027-07-06"))).message).toContain("waiting for payment");
    h.s = { ...APPROVED, paymentReminderWords: "Test words: {balance} due {date}." };
    expect((await paymentReminders(at("2027-07-06"))).sent).toBe(1);
    expect(h.emails[0].text).toBe("Test words: $100.00 due Friday, July 9, 2027.");
  });

  it("question (b), built with today as the default: before the deposit, the reminder may name the deposit still missing", async () => {
    const DEP = { ...APPROVED, paymentReminderWords: "Test words: {balance} due {date}.", depositOn: "yes", depositWords: "Approved deposit words.", depositKind: "percent", depositValue: "25" };
    const o = await mkOrder("2027-09-17", { total: 20000 });
    h.s = DEP; // default "balance": the whole balance, as today
    await sendPaymentReminderNow(o.id, null, at("2027-09-14"));
    expect(h.emails.at(-1)!.text).toBe("Test words: $200.00 due Friday, September 17, 2027.");
    h.s = { ...DEP, paymentReminderBeforeDeposit: "deposit" };
    await sendPaymentReminderNow(o.id, null, at("2027-09-15"));
    expect(h.emails.at(-1)!.text).toBe("Test words: $50.00 due Friday, September 17, 2027.");
    // deposits off: the balance as today, whatever the choice
    h.s = { ...DEP, depositOn: "no", paymentReminderBeforeDeposit: "deposit" };
    await sendPaymentReminderNow(o.id, null, at("2027-09-16"));
    expect(h.emails.at(-1)!.text).toBe("Test words: $200.00 due Friday, September 17, 2027.");
    expect(SETTING_DEFAULTS.paymentReminderBeforeDeposit).toBe("balance");
  });

  it("audit: with Balance by Link on, a confirmed day paid at its deposit gets the link (the link takes that balance)", async () => {
    const BAL = { ...APPROVED, depositOn: "yes", depositWords: "Approved deposit words.", depositBalanceByLink: true };
    const conf = await mkOrder("2027-08-13", { status: "CONFIRMED", total: 20000, paid: 10000 });
    // no deposit recorded on it: the link cannot take its balance, so no link is sent (as before)
    h.s = BAL;
    expect((await sendPaymentReminderNow(conf.id, null, at("2027-08-10"))).message).toContain("waiting for payment");
    await db.insert(schema.auditLog).values({ action: "order.deposit_confirmed", entityType: "order", entityId: String(conf.id), after: {} });
    // switch Off: as before
    h.s = { ...BAL, depositBalanceByLink: false };
    expect((await sendPaymentReminderNow(conf.id, null, at("2027-08-10"))).message).toContain("waiting for payment");
    h.s = BAL;
    const r = await sendPaymentReminderNow(conf.id, null, at("2027-08-10"));
    expect(r.ok).toBe(true);
    expect(h.emails.at(-1)!.text).toMatch(new RegExp(`^Test words: order \\d+, \\$100\\.00 due Friday, August 13, 2027\\. \\S*/pay/\\d+\\?t=\\S+$`));
  });

  it("Send Payment Reminder by hand: ignores the most sends, is logged, and never twice the same day", async () => {
    h.s = { ...APPROVED, paymentReminderMax: "1" };
    const o = await mkOrder("2027-08-13");
    expect((await paymentReminders(at("2027-08-10"))).sent).toBe(1);
    const r = await sendPaymentReminderNow(o.id, null, at("2027-08-11"));
    expect(r).toEqual({ ok: true, message: "Payment reminder emailed to cust@example.com." });
    expect((await sendPaymentReminderNow(o.id, null, at("2027-08-11"))).ok).toBe(false);
    expect((await paymentReminders(at("2027-08-12"))).sent).toBe(0); // the job's most sends was already reached
    const rows = await reminderRows(o.id);
    expect(rows.map((x) => (x.after as { manual: boolean }).manual)).toEqual([false, true]);
    expect(h.emails).toHaveLength(2);
  });

  it("the days setting is checked; the approved words only come through the approval flow", () => {
    expect(parseReminderDays("3,1")).toEqual([3, 1]);
    expect(parseReminderDays("-2, 0, 7")).toEqual([7, 0, -2]);
    for (const bad of ["", "a", "3,,x", "61", "-31", "1.5"]) expect(parseReminderDays(bad), bad).toBeNull();
    const days = configDef("paymentReminderDays")!;
    expect(validateConfig(days, "3,1").ok).toBe(true);
    expect(validateConfig(days, "3;1").ok).toBe(false);
    const max = configDef("paymentReminderMax")!;
    expect(validateConfig(max, "5").ok).toBe(true);
    expect(validateConfig(max, "6").ok).toBe(false);
    expect(configDef("paymentRemindersOn")).toMatchObject({ mode: "edit", type: "bool", label: "Payment Reminder Emails" });
    for (const k of ["paymentReminderSubject", "paymentReminderWords", "paymentReminderSubjectDraft", "paymentReminderWordsDraft"]) expect(configDef(k)?.mode, k).toBe("page");
    expect(DRAFT_WORDS.paymentReminderSubject).toMatchObject({ draftKey: "paymentReminderSubjectDraft", approvedKey: "paymentReminderSubject" });
    expect(DRAFT_WORDS.paymentReminder).toMatchObject({ draftKey: "paymentReminderWordsDraft", approvedKey: "paymentReminderWords" });
  });

  it("is a daily job and the order page shows the button only when ready, for Owner and Secretary", () => {
    expect(JOB_LIST.some((j) => j.name === "Payment reminders")).toBe(true);
    expect(readFileSync("src/app/api/cron/release-holds/route.ts", "utf8")).toContain('runJob("Payment reminders"');
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain("PR.reminderLine(o)");
    expect(page).toContain('(staff.role === "owner" || staff.role === "secretary")');
    const actions = readFileSync("src/app/admin/(app)/orders/[id]/reminder-actions.ts", "utf8");
    expect(actions.match(/requireStaff\(\["owner", "secretary"\]\)/g)).toHaveLength(2);
    const lib = readFileSync("src/lib/payment-reminders.ts", "utf8");
    for (const f of [lib, actions]) {
      expect(f).not.toMatch(/@\/lib\/(sola|stripe|refund|saved-card|money-alternatives|late-payment|staff-hold)/);
      expect(f).not.toMatch(/setOrderStatus|markPaid|markGroupPaid|db\.update|db\.delete/);
    }
  });
});
