import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { balanceDueCents } from "@/lib/balance-due";
import { writtenDay } from "@/lib/deposit-rules";
import { orderNumber } from "@/lib/order-number";
import { cleanWords } from "@/lib/draft-words";
import { approvedReminder, fillReminder, reminderDueDay, reminderMax, reminderSchedule, remindersOn, remindersReady } from "@/lib/payment-reminder-rules";

/**
 * Payment reminder emails (Website-First specification p7 and p8; Complete Rental System p26 #75-#79), sitting beside
 * the Owner-only balance email of B-20 (src/lib/deposit-balance.ts). An order with a balance due gets the Owner's
 * APPROVED reminder email on the chosen days before (or after) its due day, at most paymentReminderMax times by the daily
 * job; staff can send one by hand from the order page, or turn reminders off for one order.
 * Messages only: nothing here charges, voids, refunds, cancels or forfeits anything. Off (the default) = nothing runs.
 * Payment emails are transactional: they need no opt-in, and a promotional unsubscribe does not stop them (the approved
 * unsubscribe page: "Booking and payment emails will still reach you"). On Shabbos and Yom Tov the email is held and goes
 * out right after, as invoices (sendOrHoldInvoiceEmail).
 * Kept in the audit log (no new column): order.payment_reminder (one row per send, with its day) and
 * order.payment_reminders_off (the latest row says whether reminders are off for that order).
 */
type St = Record<string, unknown>;
export type ReminderSend = { at: Date; day: string; dueDay: string; manual: boolean; to: string; held: string | null; by: string | null };
export type ReminderState = { off: boolean; sent: ReminderSend[] };

/** A45: the approved reminder text words while Payment Reminder Texts is On, else "" (no text: today). */
export function reminderTextWords(st: St): string {
  const v = st.paymentReminderTextsOn;
  if (!(v === true || v === "true")) return "";
  return cleanWords(st.paymentReminderTextWords);
}

const REMINDER_STATUSES = ["PENDING_PAYMENT", "CONFIRMED"] as const;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const easternDay = (now: Date) => now.toLocaleDateString("en-CA", { timeZone: "America/New_York" });

export async function reminderState(orderId: number): Promise<ReminderState> {
  const rows = await db
    .select({ action: schema.auditLog.action, after: schema.auditLog.after, at: schema.auditLog.createdAt, name: schema.adminUsers.name, userId: schema.auditLog.userId })
    .from(schema.auditLog)
    .leftJoin(schema.adminUsers, eq(schema.adminUsers.id, schema.auditLog.userId))
    .where(and(eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId)), inArray(schema.auditLog.action, ["order.payment_reminder", "order.payment_reminders_off"])))
    .orderBy(asc(schema.auditLog.id));
  let off = false;
  const sent: ReminderSend[] = [];
  for (const r of rows) {
    const a = (r.after ?? {}) as Record<string, unknown>;
    if (r.action === "order.payment_reminders_off") off = a.off === true;
    else sent.push({ at: r.at, day: String(a.day ?? ""), dueDay: String(a.dueDay ?? ""), manual: a.manual === true, to: String(a.to ?? ""), held: (a.held as string | null) ?? null, by: a.manual ? (r.name ?? (r.userId ? "Staff" : "Owner")) : null });
  }
  return { off, sent };
}

type OrderRow = typeof schema.orders.$inferSelect;
type CustomerRow = typeof schema.customers.$inferSelect | null;

/**
 * The due day and amount a reminder is about. Usually the order's due day and its balance (today); with a payment plan
 * (paymentPlanOn, Off to start) the next part's date and what is left of it. `perPart`: the most sends count per part.
 */
async function dueFor(o: OrderRow, st: St): Promise<{ dueDay: string; cents: number; perPart: boolean }> {
  const plan = await (await import("@/lib/payment-plan")).planDue(st, o);
  if (plan) return { dueDay: plan.dueDay, cents: Math.min(plan.cents, balanceDueCents(o)), perPart: true };
  // Question (b) for Abraham (Dec 3, 2026), built with today as the default: "deposit" names the deposit still missing
  // (what the payment link asks for) on an order still waiting for payment while deposits are active
  if (String(st?.paymentReminderBeforeDeposit ?? "balance") === "deposit" && o.status === "PENDING_PAYMENT") {
    const DR = await import("@/lib/deposit-rules");
    const plan2 = DR.depositPlan([DR.planDay(o)], st);
    if (plan2) return { dueDay: reminderDueDay(o.eventDate, st), cents: Math.min(plan2.needCents, balanceDueCents(o)), perPart: false };
  }
  return { dueDay: reminderDueDay(o.eventDate, st), cents: balanceDueCents(o), perPart: false };
}
const countedSends = (s: ReminderState, due: { dueDay: string; perPart: boolean }) => (due.perPart ? s.sent.filter((x) => x.dueDay === due.dueDay) : s.sent).length;

/** Why this order cannot get a reminder now (null = it can). Never touches money. */
async function refusal(o: OrderRow, c: CustomerRow, st: St): Promise<string | null> {
  if (!(REMINDER_STATUSES as readonly string[]).includes(o.status)) return "Reminders go only for an order waiting for payment or confirmed.";
  if (balanceDueCents(o) <= 0) return "Nothing is due on this order.";
  const email = c?.email?.trim() ?? "";
  if (!EMAIL_RE.test(email)) return "This customer has no email address.";
  // the payment link opens the pay form only for an order waiting for payment: never send a link that cannot be used
  // audit (Dec 3, 2026): with Balance by Link on (B-20, Off to start), a confirmed day whose deposit was paid can pay its
  // balance on the link, so that link is usable and the reminder may carry it
  if ((approvedReminder(st).words.includes("{link}") || cleanTextWords(st?.paymentReminderTextWords).includes("{link}")) && o.status !== "PENDING_PAYMENT" && !(await balanceLinkWorks(o, st))) return "The approved words have the payment link, and the link only takes payment for an order waiting for payment. Record the payment when it comes in, or use Charge Card Now.";
  return null;
}

/** True when the payment link takes this confirmed order's balance now (Balance by Link, Off to start). */
async function balanceLinkWorks(o: OrderRow, st: St): Promise<boolean> {
  if (o.status !== "CONFIRMED") return false;
  const BL = await import("@/lib/deposit-balance-link");
  if (!BL.balanceByLinkOn(st) && !(await import("@/lib/payment-plan")).planLinkOn(st)) return false; // or a plan's next part (question (c), Off)
  const g = await (await import("@/lib/orders")).getPaymentGroup(o.id);
  const bal = g ? await BL.linkBalance(g.orders, st) : null;
  return Boolean(bal?.orderIds.includes(o.id));
}

/** A45: the Owner's reminder text words, trimmed; empty means no text. */
export const cleanTextWords = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 480);

async function deliver(o: OrderRow, c: NonNullable<CustomerRow>, st: St, opts: { manual: boolean; userId: number | null; now: Date }) {
  const a = approvedReminder(st);
  const due = await dueFor(o, st);
  const dueDay = due.dueDay;
  const { payPageLink } = await import("@/lib/rental-terms");
  const v = { order: orderNumber(o.id), balanceCents: due.cents, date: writtenDay(dueDay), link: a.words.includes("{link}") || cleanTextWords(st?.paymentReminderTextWords).includes("{link}") ? payPageLink(o.id) : "" };
  const to = c.email!.trim();
  const { sendOrHoldInvoiceEmail } = await import("@/lib/invoice-send");
  const r = await sendOrHoldInvoiceEmail({ to, subject: fillReminder(a.subject, v), body: fillReminder(a.words, v), userId: opts.userId, now: opts.now });
  // A45 (Off): the same reminder by text, in the Owner's own text words (empty = no text, today), to the order's text number
  const textWords = cleanTextWords(st?.paymentReminderTextWords);
  const textTo = textWords ? o.textPhone || c.phone : null;
  if (textWords && textTo) {
    const { sendSms } = await import("@/lib/notify");
    await sendSms(textTo, fillReminder(textWords, v), { kind: "transactional", event: "payment_reminder", orderId: o.id, customerId: c.id });
  }
  const day = easternDay(opts.now);
  // Payments A45 (Dec 3, 2026): the same reminder as a text too, only while Payment Reminder Texts is On and its words
  // are approved (Off = today: email only). Text consent is checked by the usual sender (no consent = no text). Cost:
  // about $0.0083 per text segment (Twilio, US), listed for Abraham's yes before it is turned on.
  const tw = reminderTextWords(st);
  let texted: boolean | null = null;
  if (tw && c.phone?.trim() && !r.held) {
    const { sendSms } = await import("@/lib/notify");
    const t = await sendSms(c.phone.trim(), fillReminder(tw, v), { kind: "transactional", event: "payment_reminder", orderId: o.id, customerId: c.id, userId: opts.userId });
    texted = t.sent;
  }
  await db.insert(schema.auditLog).values({ userId: opts.userId, action: "order.payment_reminder", entityType: "order", entityId: String(o.id), after: { day, dueDay, balanceCents: v.balanceCents, to, manual: opts.manual, held: r.held?.toISOString() ?? null, charged: false, ...(texted === null ? {} : { texted }) } });
  return r;
}

/** The daily job: On, with approved words, sends each order's reminder on its days. Off = nothing (no job row). */
export async function paymentReminders(now = new Date()): Promise<{ sent: number; skipped?: string; failed?: number }> {
  const st = (await getSettings()) as unknown as St;
  if (!remindersOn(st)) return { sent: 0 };
  if (!remindersReady(st)) return { sent: 0, skipped: "no approved reminder words" };
  const today = easternDay(now);
  const max = reminderMax(st);
  const shift = (d: number) => new Date(Date.parse(`${today}T12:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
  const rows = await db
    .select({ o: schema.orders, c: schema.customers })
    .from(schema.orders)
    .leftJoin(schema.customers, eq(schema.customers.id, schema.orders.customerId))
    .where(and(inArray(schema.orders.status, [...REMINDER_STATUSES]), gte(schema.orders.eventDate, shift(-120)), lte(schema.orders.eventDate, shift(160))));
  let sent = 0;
  let failed = 0;
  for (const { o, c } of rows) {
    if (await refusal(o, c, st)) continue;
    const due = await dueFor(o, st);
    if (!reminderSchedule(due.dueDay, st).includes(today)) continue;
    const s = await reminderState(o.id);
    if (s.off || s.sent.some((x) => x.day === today) || countedSends(s, due) >= max) continue;
    try {
      await deliver(o, c!, st, { manual: false, userId: null, now });
      sent++;
    } catch (e) {
      failed++;
      console.error(`[payment reminders] order ${orderNumber(o.id)} not sent`, e);
    }
  }
  // a failed email is tried again by the job's own retry; the ones sent today are never sent twice
  if (failed) throw new Error(`${failed} payment reminder email${failed === 1 ? "" : "s"} could not be sent (${sent} sent).`);
  return { sent };
}

/** Send Payment Reminder on the order page (Owner and Secretary, checked by the caller). Ignores the most sends, not the rest. */
export async function sendPaymentReminderNow(orderId: number, userId: number | null, now = new Date()): Promise<{ ok: boolean; message: string }> {
  const st = (await getSettings()) as unknown as St;
  if (!remindersReady(st)) return { ok: false, message: "Payment reminder emails are off or their words are not approved. Nothing was sent." };
  const [row] = await db.select({ o: schema.orders, c: schema.customers }).from(schema.orders).leftJoin(schema.customers, eq(schema.customers.id, schema.orders.customerId)).where(eq(schema.orders.id, orderId)).limit(1);
  if (!row) return { ok: false, message: "Order not found." };
  const why = await refusal(row.o, row.c, st);
  if (why) return { ok: false, message: `Not sent. ${why}` };
  const s = await reminderState(orderId);
  if (s.sent.some((x) => x.day === easternDay(now))) return { ok: false, message: "A payment reminder was already sent today. Nothing was sent again." };
  try {
    const r = await deliver(row.o, row.c!, st, { manual: true, userId, now });
    return { ok: true, message: r.held ? `It is Shabbos or Yom Tov: the payment reminder goes to ${row.c!.email!.trim()} by itself right after.` : `Payment reminder emailed to ${row.c!.email!.trim()}.` };
  } catch {
    return { ok: false, message: "The email could not be sent. Nothing was logged as sent; please try again." };
  }
}

/** Turn reminders off (or on again) for one order: logged, nothing else changes. */
export async function setOrderRemindersOff(orderId: number, off: boolean, userId: number | null): Promise<void> {
  const s = await reminderState(orderId);
  if (s.off === off) return;
  await db.insert(schema.auditLog).values({ userId, action: "order.payment_reminders_off", entityType: "order", entityId: String(orderId), before: { off: s.off }, after: { off } });
}

/** For the order page: null while the switch is Off or no words are approved (then nothing is shown, as today). */
export async function reminderLine(o: OrderRow, now = new Date()): Promise<{ off: boolean; next: string[]; sent: ReminderSend[]; max: number } | null> {
  const st = (await getSettings()) as unknown as St;
  if (!remindersReady(st)) return null;
  const s = await reminderState(o.id);
  const today = easternDay(now);
  const d = await dueFor(o, st);
  const left = Math.max(0, reminderMax(st) - countedSends(s, d)); // a reminder sent by hand counts too
  const due = balanceDueCents(o) > 0 && (REMINDER_STATUSES as readonly string[]).includes(o.status);
  const next = s.off || !due ? [] : reminderSchedule(d.dueDay, st).filter((d) => d >= today && !s.sent.some((x) => x.day === d)).slice(0, left);
  return { off: s.off, next, sent: s.sent, max: reminderMax(st) };
}
