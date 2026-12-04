import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { bookingLock } from "@/lib/jewish-calendar";

/**
 * Books deep check BK-02 (Dec 3, 2026): telling the customer about a corrected delivery time. Orders, the order page,
 * "Notify the Customer of a Changed Time", chosen per change:
 *  - "none" (the default, today's behavior): no message.
 *  - "text" / "email": the words on Settings, New Plan Words, Changed Delivery Time. Until the Owner approves both lines
 *    (message and email subject) they are only shown and kept as a draft; nothing goes to the customer.
 *  - "task": a "Call customer" task on the order for staff.
 * Never sent on Shabbos or Yom Tov; a number that replied STOP is never texted (sendSms refuses it).
 */
import { CHANGED_TIME_MODES } from "@/lib/changed-time-modes";
export { CHANGED_TIME_MODES };

/** The default draft words (also the Owner's draft on New Plan Words until changed). */
export const CHANGED_TIME_DRAFT = "Hup Up Attractions: An update on your order {order}: delivery on {day} starts about {time}.";
export const CHANGED_TIME_SUBJECT_DRAFT = "Hup Up Attractions: an update on your order {order}";
const fill = (w: string, v: Record<string, string>) => w.replace(/\{(order|day|time)\}/g, (_, k: string) => v[k] ?? "");
export function changedTimeWords(orderNo: string, dayWords: string, time: string, words = CHANGED_TIME_DRAFT): string {
  return fill(words, { order: orderNo, day: dayWords, time });
}

/** The day as the customer reads it: "Mutze Shabbos" for a Saturday evening delivery, else the weekday. */
export function dayWordsFor(eventDate: string, time: string): string {
  const d = new Date(`${eventDate}T12:00:00Z`);
  const wd = d.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  const pm = /PM/i.test(time);
  if (wd === "Saturday") return pm ? "Mutze Shabbos" : "Shabbos";
  return wd;
}

export type ChangedTimeResult = { done: "nothing" | "draft" | "sent" | "task" | "held" | "blocked"; message: string; words?: string };

export async function notifyChangedTime(orderId: number, time: string, mode: string, userId: number | null, opts: { now?: Date; approved?: boolean } = {}): Promise<ChangedTimeResult> {
  if (!(mode in CHANGED_TIME_MODES)) return { done: "blocked", message: "Choose how to tell the customer." };
  if (mode === "none") return { done: "nothing", message: "No message sent." };
  const t = time.trim();
  if (!/^\d{1,2}(:\d{2})?\s?(AM|PM)$/i.test(t)) return { done: "blocked", message: "Enter the time like 8:10 PM." };
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
  if (!o) return { done: "blocked", message: "Order not found." };
  const { orderNumber } = await import("@/lib/order-number");
  const no = orderNumber(o.id);
  // Books audit (Dec 4, 2026): the Owner's approved words (Settings, New Plan Words); until both lines are approved, a draft
  const { getSettings } = await import("@/lib/settings");
  const { approvedWords, draftGroupWords } = await import("@/lib/draft-words");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const ok = approvedWords("changedTime", st);
  const dr = draftGroupWords("changedTime", st);
  const approved = opts.approved ?? Boolean(ok);
  const vals = { order: no, day: dayWordsFor(o.eventDate, t), time: t.toUpperCase().replace(/\s?(AM|PM)$/, " $1") };
  const words = fill(ok?.text ?? (dr.text || CHANGED_TIME_DRAFT), vals);
  const subject = fill(ok?.subject ?? (dr.subject || CHANGED_TIME_SUBJECT_DRAFT), vals);
  const audit = (action: string, after: Record<string, unknown>) => db.insert(schema.auditLog).values({ userId, action, entityType: "order", entityId: String(orderId), after: { mode, time: t, ...after } });

  if (mode === "task") {
    const [task] = await db.insert(schema.tasks).values({ title: "Call customer", notes: `Order ${no}: tell the customer the delivery now starts about ${t}.`, dueDate: o.eventDate, priority: "high", orderId, createdBy: userId }).returning();
    await audit("order.changed_time_task", { taskId: task.id });
    return { done: "task", message: "A Call Customer task was added." };
  }
  if (!approved) {
    await audit("order.changed_time_draft", { words });
    return { done: "draft", message: "These words are a draft until Abraham approves them (Settings, New Plan Words); nothing was sent.", words };
  }
  if (bookingLock(opts.now ?? new Date()).locked) return { done: "held", message: "Shabbos or Yom Tov: nothing is sent now. Send it after.", words };
  const [c] = o.customerId ? await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)) : [];
  if (mode === "text") {
    // BK-02 (Dec 4, 2026): like every other order text, to the order's text number, else the customer's phone
    const to = o.textPhone || c?.phone;
    if (!to) return { done: "blocked", message: "No phone number on this order." };
    const { sendSms } = await import("@/lib/notify");
    const r = await sendSms(to, words, { kind: "transactional", event: "changed_time", orderId, customerId: c?.id ?? null, userId });
    await audit("order.changed_time_sent", { via: "text", sent: r.sent, blocked: r.blocked ?? null });
    return r.sent ? { done: "sent", message: "Texted.", words } : { done: "blocked", message: r.blocked === "opted_out" ? "This number replied STOP; not texted." : r.error || "Not texted.", words };
  }
  if (!c?.email) return { done: "blocked", message: "No email address on this order." };
  const { sendEmail } = await import("@/lib/notify");
  const r = await sendEmail(c.email, subject, words);
  await audit("order.changed_time_sent", { via: "email", sent: r.sent });
  return r.sent ? { done: "sent", message: "Emailed.", words } : { done: "blocked", message: r.error || "Not emailed.", words };
}
