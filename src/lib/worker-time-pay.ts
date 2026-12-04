import { and, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan, Abraham's list of Dec 3, 2026 (Admin, workers), each behind its own switch (all Off = today). Records
 * only: nothing here pays anyone or moves money.
 * - A620 timeClockOn: staff clock in, clock out and take breaks (staff_entries "wrk_clock", one row per shift); the
 *   Owner sees the hours per person per week.
 * - A624 driverPayOn: the Owner's pay per stop times the deliveries and pickups each driver finished in the week
 *   (delivery_events "delivered" / "picked_up", each order's stop counted once).
 * - A625 mileagePayOn: the miles in the mileage log (Bookkeeping, Mileage, by driver name) times the pay per mile.
 * - A626 workerTipsOn: tips given to a worker, written down by hand (staff_entries "wrk_tip").
 * The rates are the Owner's (staff_entries "wrk_pay_rates", the newest counts).
 */
type St = Record<string, unknown> | null | undefined;
type Who = { userId: number | null; role: string };
export const timeClockOn = (st: St) => st?.timeClockOn === true;
export const driverPayOn = (st: St) => st?.driverPayOn === true;
export const mileagePayOn = (st: St) => st?.mileagePayOn === true;
export const workerTipsOn = (st: St) => st?.workerTipsOn === true;
export const anyPaySheetOn = (st: St) => driverPayOn(st) || mileagePayOn(st) || workerTipsOn(st);
export class WorkerError extends Error {}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** The Sunday that starts the week of this date. */
export function weekStartOf(iso: string): string {
  if (!ISO.test(iso)) throw new WorkerError("Choose a date.");
  return addDays(iso, -new Date(`${iso}T12:00:00Z`).getUTCDay());
}
const easternDate = (col: unknown) => sql`((${col}) at time zone 'America/New_York')::date`;

/* ---------------- A620 time clock ---------------- */

type Shift = { in: string; out: string | null; breaks: { start: string; end: string | null }[] };
export type ClockAction = "in" | "out" | "break_start" | "break_end";
export const CLOCK_ACTIONS: ClockAction[] = ["in", "out", "break_start", "break_end"];

async function openShift(userId: number) {
  const [r] = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "wrk_clock"), eq(schema.staffEntries.userId, userId), eq(schema.staffEntries.status, "open"), sql`${schema.staffEntries.data}->>'out' is null`)).orderBy(desc(schema.staffEntries.createdAt)).limit(1);
  return r ?? null;
}

/** Where the person is now: out, working or on a break. */
export async function clockState(userId: number): Promise<"out" | "working" | "break"> {
  const r = await openShift(userId);
  if (!r) return "out";
  const s = r.data as unknown as Shift;
  return s.breaks?.some((b) => !b.end) ? "break" : "working";
}

/** Clock in, out, or start or end a break, for oneself. record: staff_entries "wrk_clock" and auditLog "worker.clock". */
export async function clock(action: ClockAction, who: Who, now = new Date()) {
  if (!who.userId) throw new WorkerError("Sign in with your own account to use the time clock.");
  if (!CLOCK_ACTIONS.includes(action)) throw new WorkerError("Choose a clock button.");
  const at = now.toISOString();
  const cur = await openShift(who.userId);
  const s = cur ? ({ ...(cur.data as unknown as Shift), breaks: [...((cur.data as unknown as Shift).breaks ?? [])] } as Shift) : null;
  if (action === "in") {
    if (s) throw new WorkerError("You are already clocked in.");
    const data: Shift = { in: at, out: null, breaks: [] };
    const [r] = await db.insert(schema.staffEntries).values({ kind: "wrk_clock", userId: who.userId, data } as typeof schema.staffEntries.$inferInsert).returning({ id: schema.staffEntries.id });
    await db.insert(schema.auditLog).values({ userId: who.userId, action: "worker.clock", entityType: "staff_entry", entityId: String(r.id), after: { action, at } });
    return;
  }
  if (!s || !cur) throw new WorkerError("Clock in first.");
  const onBreak = s.breaks.find((b) => !b.end);
  if (action === "break_start") {
    if (onBreak) throw new WorkerError("You are already on a break.");
    s.breaks.push({ start: at, end: null });
  } else if (action === "break_end") {
    if (!onBreak) throw new WorkerError("You are not on a break.");
    onBreak.end = at;
  } else {
    if (onBreak) onBreak.end = at;
    s.out = at;
  }
  await db.update(schema.staffEntries).set({ data: s as unknown as Record<string, unknown> }).where(eq(schema.staffEntries.id, cur.id));
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "worker.clock", entityType: "staff_entry", entityId: String(cur.id), after: { action, at } });
}

const mins = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 60_000));
/** Minutes worked in a shift (breaks taken off); an unfinished shift counts up to now. */
export function shiftMinutes(s: Shift, now = new Date()): number {
  const end = s.out ?? now.toISOString();
  return Math.max(0, mins(s.in, end) - (s.breaks ?? []).reduce((t, b) => t + mins(b.start, b.end ?? end), 0));
}

/** Owner: each person's hours in the week starting on this Sunday (by the day they clocked in, Eastern time). */
export async function weeklyHours(weekStart: string, now = new Date()) {
  const to = addDays(weekStart, 6);
  const rows = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "wrk_clock"), eq(schema.staffEntries.status, "open"), sql`${easternDate(sql`(${schema.staffEntries.data}->>'in')::timestamptz`)} between ${weekStart} and ${to}`));
  const staff = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers);
  const by = new Map<number, { minutes: number; shifts: number }>();
  for (const r of rows) {
    const t = by.get(r.userId!) ?? { minutes: 0, shifts: 0 };
    t.minutes += shiftMinutes(r.data as unknown as Shift, now);
    t.shifts++;
    by.set(r.userId!, t);
  }
  return [...by.entries()].map(([userId, t]) => ({ userId, name: staff.find((s) => s.id === userId)?.name ?? "Someone", ...t })).sort((a, b) => a.name.localeCompare(b.name));
}

/* ---------------- A624 / A625 / A626 pay sheets ---------------- */

const ownerOnly = (who: Who) => {
  if (who.role !== "owner") throw new WorkerError("Only the Owner can do this.");
};
/** "12.50" -> 1250; empty -> 0. */
export function dollarsToCents(v: unknown): number {
  const t = String(v ?? "").trim().replace(/^\$/, "");
  if (!t) return 0;
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(t)) throw new WorkerError("Write an amount like 12.50");
  return Math.round(Number(t) * 100);
}

export async function payRates(): Promise<{ perStopCents: number; perMileCents: number }> {
  const [r] = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "wrk_pay_rates"), eq(schema.staffEntries.status, "open"))).orderBy(desc(schema.staffEntries.id)).limit(1);
  return { perStopCents: Number(r?.data.perStopCents ?? 0), perMileCents: Number(r?.data.perMileCents ?? 0) };
}

/** Owner: the pay per stop and per mile. record: staff_entries "wrk_pay_rates" (the old one replaced) and auditLog "worker.pay_rates". */
export async function setPayRates(perStopCents: number, perMileCents: number, who: Who) {
  ownerOnly(who);
  const before = await payRates();
  await db.update(schema.staffEntries).set({ status: "replaced" }).where(and(eq(schema.staffEntries.kind, "wrk_pay_rates"), eq(schema.staffEntries.status, "open")));
  await db.insert(schema.staffEntries).values({ kind: "wrk_pay_rates", userId: who.userId, data: { perStopCents, perMileCents } } as typeof schema.staffEntries.$inferInsert);
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "worker.pay_rates", entityType: "staff_entry", entityId: "pay_rates", before, after: { perStopCents, perMileCents } });
}

/** Owner: write down a tip given to a worker. record: staff_entries "wrk_tip" and auditLog "worker.tip". */
export async function addTip(userId: number, cents: number, date: string, note: string, who: Who) {
  ownerOnly(who);
  if (!ISO.test(date)) throw new WorkerError("Choose the date.");
  if (!(cents > 0)) throw new WorkerError("Write the tip amount.");
  const [u] = await db.select({ id: schema.adminUsers.id }).from(schema.adminUsers).where(eq(schema.adminUsers.id, userId)).limit(1);
  if (!u) throw new WorkerError("Choose a worker.");
  const clean = String(note ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (/[<>]/.test(clean)) throw new WorkerError("Plain words only (no < or >).");
  const data = { cents, date, note: clean };
  const [r] = await db.insert(schema.staffEntries).values({ kind: "wrk_tip", userId, data } as typeof schema.staffEntries.$inferInsert).returning({ id: schema.staffEntries.id });
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "worker.tip", entityType: "staff_entry", entityId: String(r.id), after: { worker: userId, ...data } });
}

const norm = (s: string | null | undefined) => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** The week's pay sheet (a record only): stops, miles and tips per worker, with the amounts at the Owner's rates. */
export async function paySheet(weekStart: string) {
  const to = addDays(weekStart, 6);
  const staff = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers).where(eq(schema.adminUsers.active, true));
  const rates = await payRates();
  const ev = await db
    .select({ orderId: schema.deliveryEvents.orderId, stop: schema.deliveryEvents.stop, userId: schema.deliveryEvents.userId })
    .from(schema.deliveryEvents)
    .where(and(inArray(schema.deliveryEvents.stage, ["delivered", "picked_up"]), sql`${easternDate(schema.deliveryEvents.at)} between ${weekStart} and ${to}`));
  const stops = new Map<number, Set<string>>();
  for (const e of ev) if (e.userId) stops.set(e.userId, (stops.get(e.userId) ?? new Set()).add(`${e.orderId}:${e.stop}`));
  const trips = await db.select({ driver: schema.bookMileage.driver, tenths: schema.bookMileage.milesTenths }).from(schema.bookMileage).where(and(gte(schema.bookMileage.tripDate, weekStart), lte(schema.bookMileage.tripDate, to)));
  const tips = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "wrk_tip"), eq(schema.staffEntries.status, "open"), sql`${schema.staffEntries.data}->>'date' between ${weekStart} and ${to}`));
  const rows = staff.map((s) => {
    const n = stops.get(s.id)?.size ?? 0;
    const tenths = trips.filter((t) => norm(t.driver) === norm(s.name)).reduce((t, x) => t + x.tenths, 0);
    const tipCents = tips.filter((t) => t.userId === s.id).reduce((t, x) => t + Number(x.data.cents ?? 0), 0);
    const stopPayCents = n * rates.perStopCents;
    const milePayCents = Math.round((tenths * rates.perMileCents) / 10);
    return { userId: s.id, name: s.name, stops: n, stopPayCents, milesTenths: tenths, milePayCents, tipCents };
  });
  return { weekStart, weekEnd: to, rates, rows: rows.filter((r) => r.stops || r.milesTenths || r.tipCents).sort((a, b) => a.name.localeCompare(b.name)) };
}
