import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan, Abraham's list of Dec 3, 2026, 2:52 PM ET (Admin, staff), each behind its own switch (all Off = today).
 * One row each in staff_entries (migration 0181). Staff only; nothing is sent to customers, nothing about money.
 * - A615 staffShiftsOn: a worker asks to take an open stop, or offers their own stop to trade; the Owner or Secretary
 *   approves (only then the stop's driver changes) or declines.
 * - A619 staffTimeOffOn: time-off requests, approved or declined by the Owner or Secretary.
 * - A627 staffTrainingOn: training items with a quiz question (staffTrainingList: "Title | Question | Answer").
 * - A628 staffSafetyOn: safety records per worker (what, date done, date it runs out), and what runs out soon.
 * - A629 staffSurveyOn: the manager's post-event survey (1 to 5 and a note) per order.
 * - A630 staffEventReportOn: a worker's event report per order (what happened, any problem).
 * - A632 staffPositionsOn: the positions list (staffPositions, one a line) and each worker's position.
 */
type St = Record<string, unknown> | null | undefined;
const on = (st: St, k: string) => st?.[k] === true;
export const staffShiftsOn = (st: St) => on(st, "staffShiftsOn");
export const staffTimeOffOn = (st: St) => on(st, "staffTimeOffOn");
export const staffTrainingOn = (st: St) => on(st, "staffTrainingOn");
export const staffSafetyOn = (st: St) => on(st, "staffSafetyOn");
export const staffSurveyOn = (st: St) => on(st, "staffSurveyOn");
export const staffEventReportOn = (st: St) => on(st, "staffEventReportOn");
export const staffPositionsOn = (st: St) => on(st, "staffPositionsOn");
export const anyStaffExtrasOn = (st: St) => [staffShiftsOn, staffTimeOffOn, staffTrainingOn, staffSafetyOn, staffSurveyOn, staffEventReportOn, staffPositionsOn].some((f) => f(st));

export class StaffExtrasError extends Error {}
type Who = { userId: number | null; role: string };
const isManager = (w: Who) => w.role === "owner" || w.role === "secretary";
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const clean = (v: unknown, max: number) => {
  const t = String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  if (/[<>]/.test(t)) throw new StaffExtrasError("Plain words only (no < or >).");
  return t;
};
async function audit(who: Who, action: string, entityId: string, after: Record<string, unknown>) {
  await db.insert(schema.auditLog).values({ userId: who.userId, action, entityType: "staff_entry", entityId, after });
}
async function add(kind: string, who: Who, data: Record<string, unknown>, orderId: number | null = null, userId = who.userId) {
  const [r] = await db.insert(schema.staffEntries).values({ kind, userId, orderId, data }).returning({ id: schema.staffEntries.id });
  await audit(who, `staff.${kind}`, String(r.id), { orderId, userId, ...data });
  return r.id;
}
export async function entries(kind: string, filter: { userId?: number; status?: string; orderId?: number } = {}) {
  const conds = [eq(schema.staffEntries.kind, kind)];
  if (filter.userId) conds.push(eq(schema.staffEntries.userId, filter.userId));
  if (filter.status) conds.push(eq(schema.staffEntries.status, filter.status));
  if (filter.orderId) conds.push(eq(schema.staffEntries.orderId, filter.orderId));
  return db.select().from(schema.staffEntries).where(and(...conds)).orderBy(desc(schema.staffEntries.createdAt)).limit(200);
}

/** Approve or decline an open request (shift or time off). Managers only. record: auditLog "staff.decide". */
export async function decide(id: number, approve: boolean, who: Who): Promise<void> {
  if (!isManager(who)) throw new StaffExtrasError("Only the Owner or the Secretary can decide.");
  const [e] = await db.select().from(schema.staffEntries).where(eq(schema.staffEntries.id, id)).limit(1);
  if (!e || e.status !== "open" || !["shift_take", "shift_offer", "time_off"].includes(e.kind)) throw new StaffExtrasError("That request is not open.");
  if (approve && e.kind !== "time_off") {
    const stop = String(e.data.stop);
    const to = e.kind === "shift_take" ? e.userId : Number(e.data.takenBy ?? 0) || null;
    if (!to) throw new StaffExtrasError("Nobody has taken this stop yet.");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, Number(e.orderId))).limit(1);
    if (!o) throw new StaffExtrasError("Order not found.");
    const cur = stop === "delivery" ? o.deliveryDriverId : o.pickupDriverId;
    const expected = e.kind === "shift_take" ? null : e.userId;
    if ((cur ?? null) !== expected) throw new StaffExtrasError("The stop's driver changed since the request. Ask again.");
    await db.update(schema.orders).set(stop === "delivery" ? { deliveryDriverId: to } : { pickupDriverId: to }).where(eq(schema.orders.id, o.id));
  }
  await db.update(schema.staffEntries).set({ status: approve ? "approved" : "declined", decidedBy: who.userId, decidedAt: new Date() }).where(eq(schema.staffEntries.id, id));
  await audit(who, "staff.decide", String(id), { kind: e.kind, approve, orderId: e.orderId });
}

/** A615: ask to take an open stop (no driver yet). */
export async function askToTake(orderId: number, stop: string, who: Who) {
  if (stop !== "delivery" && stop !== "pickup") throw new StaffExtrasError("Choose the delivery or the pickup.");
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) throw new StaffExtrasError("Order not found.");
  if ((stop === "delivery" ? o.deliveryDriverId : o.pickupDriverId) != null) throw new StaffExtrasError("That stop already has a driver.");
  const open = (await entries("shift_take", { orderId, status: "open" })).some((e) => e.data.stop === stop && e.userId === who.userId);
  if (open) throw new StaffExtrasError("You already asked for this stop.");
  return add("shift_take", who, { stop }, orderId);
}
/** A615: offer my own stop to trade; another worker takes it; then a manager approves. */
export async function offerStop(orderId: number, stop: string, note: unknown, who: Who) {
  if (stop !== "delivery" && stop !== "pickup") throw new StaffExtrasError("Choose the delivery or the pickup.");
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o || (stop === "delivery" ? o.deliveryDriverId : o.pickupDriverId) !== who.userId) throw new StaffExtrasError("You can only offer your own stops.");
  return add("shift_offer", who, { stop, note: clean(note, 200) }, orderId);
}
export async function takeOffer(id: number, who: Who) {
  const [e] = await db.select().from(schema.staffEntries).where(eq(schema.staffEntries.id, id)).limit(1);
  if (!e || e.kind !== "shift_offer" || e.status !== "open") throw new StaffExtrasError("That offer is not open.");
  if (e.userId === who.userId) throw new StaffExtrasError("That is your own offer.");
  if (e.data.takenBy) throw new StaffExtrasError("Someone already took it.");
  await db.update(schema.staffEntries).set({ data: { ...e.data, takenBy: who.userId } }).where(eq(schema.staffEntries.id, id));
  await audit(who, "staff.shift_offer_taken", String(id), { takenBy: who.userId });
}

/** A619 */
export async function askTimeOff(from: string, to: string, reason: unknown, who: Who) {
  if (!ISO.test(from) || !ISO.test(to) || to < from) throw new StaffExtrasError("Choose the first and last day off.");
  return add("time_off", who, { from, to, reason: clean(reason, 200) });
}

/** A627: "Title | Question | Answer" lines. */
export function trainingItems(st: St): { title: string; question: string; answer: string }[] {
  return String(st?.staffTrainingList ?? "").split(/\r?\n/).map((l) => l.split("|").map((p) => p.trim())).filter((p) => p[0]).slice(0, 30).map(([title, question = "", answer = ""]) => ({ title: title.slice(0, 80), question: question.slice(0, 200), answer: answer.slice(0, 80) }));
}
/** Saved as passed only when the answer matches (any capitals and spaces). Returns true when passed. */
export async function takeTraining(title: string, answer: unknown, st: St, who: Who): Promise<boolean> {
  const item = trainingItems(st).find((t) => t.title === title);
  if (!item) throw new StaffExtrasError("That training is not on the list.");
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const passed = !item.answer || norm(String(answer ?? "")) === norm(item.answer);
  await add("training", who, { title, passed });
  return passed;
}

/** A628: a safety record for a worker, by a manager. */
export async function addSafety(userId: number, what: unknown, done: string, expires: string, who: Who) {
  if (!isManager(who)) throw new StaffExtrasError("Only the Owner or the Secretary can add safety records.");
  const w = clean(what, 80);
  if (!w) throw new StaffExtrasError("What is the record (for example Driver License)?");
  if (!ISO.test(done) || (expires && !ISO.test(expires))) throw new StaffExtrasError("Choose the dates.");
  return add("safety", who, { what: w, done, expires: expires || null }, null, userId);
}
/** Safety records that run out within `days` days (or already ran out). */
export async function safetyDueSoon(today: string, days = 30) {
  const limit = new Date(Date.parse(`${today}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  return (await entries("safety", { status: "open" })).filter((e) => e.data.expires && String(e.data.expires) <= limit);
}

/** A629: the manager's survey after an event. */
export async function addSurvey(orderId: number, rating: unknown, note: unknown, who: Who) {
  if (!isManager(who)) throw new StaffExtrasError("Only the Owner or the Secretary can fill the survey.");
  const r = Number(rating);
  if (!Number.isInteger(r) || r < 1 || r > 5) throw new StaffExtrasError("Choose 1 to 5.");
  // Admin deep audit (Dec 4, 2026): a survey only for an order that exists (before, any number was saved)
  const [o] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) throw new StaffExtrasError("There is no order with that number.");
  return add("survey", who, { rating: r, note: clean(note, 500) }, orderId);
}
/** A630: a worker's report after an event. */
export async function addEventReport(orderId: number, text: unknown, problem: unknown, who: Who) {
  const t = clean(text, 1000);
  if (!t) throw new StaffExtrasError("Write what happened.");
  const [o] = await db.select({ id: schema.orders.id, d: schema.orders.deliveryDriverId, p: schema.orders.pickupDriverId }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) throw new StaffExtrasError("Order not found.");
  if (!isManager(who) && o.d !== who.userId && o.p !== who.userId) throw new StaffExtrasError("Only for your own stops.");
  return add("event_report", who, { text: t, problem: problem === true || problem === "1" }, orderId);
}

/** A632 */
export function positionsList(st: St): string[] {
  return [...new Set(String(st?.staffPositions ?? "").split(/\r?\n/).map((s) => s.trim().slice(0, 40)).filter((s) => s && !/[<>]/.test(s)))].slice(0, 20);
}
export async function setPosition(userId: number, position: string, st: St, who: Who) {
  if (!isManager(who)) throw new StaffExtrasError("Only the Owner or the Secretary can set positions.");
  if (position && !positionsList(st).includes(position)) throw new StaffExtrasError("Choose a position from the list.");
  const prev = await entries("position", { userId, status: "open" });
  if (prev.length) await db.update(schema.staffEntries).set({ status: "replaced", decidedBy: who.userId, decidedAt: new Date() }).where(inArray(schema.staffEntries.id, prev.map((p) => p.id)));
  if (position) await add("position", who, { position }, null, userId);
  else await audit(who, "staff.position", String(userId), { position: null });
}
export async function positionsOf(): Promise<Map<number, string>> {
  return new Map((await entries("position", { status: "open" })).map((e) => [Number(e.userId), String(e.data.position)]));
}
