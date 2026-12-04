import { isDbId } from "@/lib/db-id";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Books register rows A620, A622, A623, A633 (Complete Rental System, Appendix A p44; proof pass, Dec 3, 2026). The
 * standing rules stay: time tracking never becomes payroll by itself, nothing here pays anyone, and every report is
 * for the Owner only. Each is a Books Option, Off to start (Y3 decided "reports only"; Q9 asked about commissions and
 * contractor splits, so both are built as reports the Owner may turn on):
 *  - A620 "Time Clock": clock in, breaks and clock out for a staff member, kept in Books Records (kind time_shift),
 *    each change logged. A shift can be fixed only by the Owner, with a reason.
 *  - A633 "Staff Cost per Item": each day's clocked hours at each person's hourly rate (Staff > Rates), shared out
 *    over the items on that day's bookings by their rental amount.
 *  - A622 "Commissions": the Owner's rates per staff member (Name: 5%), on the bookings each person took (orders they
 *    made), before sales tax.
 *  - A623 "Contractor Split by Item": the Owner's rules (Item: Person: 30%), each rule's share of that item's rentals.
 */
const SHIFT = "time_shift";
const ACTIVE = ["CONFIRMED", "DELIVERED", "PICKED_UP"] as const; // as the business reports (books-business-reports LIVE)

const opt = async (k: "booksTimeClock" | "booksStaffItemCost" | "booksCommissions" | "booksContractorSplit" | "booksTimeClockSelf") => (await import("@/lib/books-options")).booksOptionNow(k);
export const timeClockOn = async () => (await opt("booksTimeClock")) === "on";
/** Every staff member clocks themselves (only themselves) on My Time Clock, while the time clock is on. Off: Books staff only. */
export const selfClockOn = async () => (await timeClockOn()) && (await opt("booksTimeClockSelf")) === "on";

/** A staff member's own shift today (open or the last one), for My Time Clock. */
export async function myShiftNow(staffId: number, now = new Date()) {
  const mine = (await shifts(nyDate(now), nyDate(now), now)).filter((x) => x.staffId === staffId);
  const open = mine.find((x) => x.open) ?? null;
  const onBreak = !!open && open.breaks.length > 0 && open.breaks[open.breaks.length - 1].to === null;
  return { open, onBreak, today: mine };
}

type Break = { from: string; to: string | null };
type ShiftDetails = { staffId: string; clockIn: string; clockOut?: string; breaks?: string };

const breaksOf = (d: Record<string, string>): Break[] => {
  try {
    return JSON.parse(d.breaks || "[]") as Break[];
  } catch {
    return [];
  }
};

/** Worked minutes of a shift: clock in to clock out less breaks (an open shift or break counts to `now`). */
export function workedMinutes(d: Record<string, string>, now = new Date()): number {
  const end = d.clockOut ? Date.parse(d.clockOut) : now.getTime();
  let ms = Math.max(0, end - Date.parse(d.clockIn));
  for (const b of breaksOf(d)) ms -= Math.max(0, (b.to ? Date.parse(b.to) : end) - Date.parse(b.from));
  return Math.max(0, Math.round(ms / 60_000));
}

async function openShift(staffId: number) {
  return (await db.select().from(schema.bookRecords).where(and(eq(schema.bookRecords.kind, SHIFT), eq(schema.bookRecords.status, "open")))).find((r) => Number(r.details.staffId) === staffId) ?? null;
}

const nyDate = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/** Clock in, start a break, end a break, or clock out. */
export async function clock(staffId: number, what: "in" | "breakStart" | "breakEnd" | "out", userId: number | null, now = new Date()) {
  const { BooksError, bookAudit } = await import("@/lib/books");
  if (!(await timeClockOn())) throw new BooksError("The time clock is off. Books Options, Time Clock, turns it on.");
  if (!isDbId(staffId)) throw new BooksError("Staff member not found.");
  const [u] = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers).where(eq(schema.adminUsers.id, staffId));
  if (!u) throw new BooksError("Staff member not found.");
  const open = await openShift(staffId);
  const at = now.toISOString();
  if (what === "in") {
    if (open) throw new BooksError(`${u.name} is already clocked in.`);
    const details: ShiftDetails = { staffId: String(staffId), clockIn: at, breaks: "[]" };
    const [r] = await db.insert(schema.bookRecords).values({ kind: SHIFT, title: u.name, details, startsOn: nyDate(now), createdBy: userId }).returning();
    await bookAudit(userId, "clock_in", "book_record", r.id, { staffId, at });
    return r;
  }
  if (!open) throw new BooksError(`${u.name} is not clocked in.`);
  const breaks = breaksOf(open.details);
  const onBreak = breaks.length > 0 && breaks[breaks.length - 1].to === null;
  const details = { ...open.details };
  if (what === "breakStart") {
    if (onBreak) throw new BooksError(`${u.name} is already on a break.`);
    details.breaks = JSON.stringify([...breaks, { from: at, to: null }]);
  } else if (what === "breakEnd") {
    if (!onBreak) throw new BooksError(`${u.name} is not on a break.`);
    breaks[breaks.length - 1].to = at;
    details.breaks = JSON.stringify(breaks);
  } else {
    if (onBreak) breaks[breaks.length - 1].to = at;
    details.breaks = JSON.stringify(breaks);
    details.clockOut = at;
  }
  await db.update(schema.bookRecords).set({ details, ...(what === "out" ? { status: "done", endsOn: nyDate(now) } : {}) }).where(eq(schema.bookRecords.id, open.id));
  await bookAudit(userId, `clock_${what === "out" ? "out" : what === "breakStart" ? "break_start" : "break_end"}`, "book_record", open.id, { staffId, at });
  return { ...open, details };
}

/** The Owner fixes a shift's times (with a reason); the old times stay in the Activity log. */
export async function fixShift(id: number, o: { clockIn: string; clockOut: string; reason: string }, s: { role: string; userId: number | null }) {
  const { BooksError, bookAudit } = await import("@/lib/books");
  if (s.role !== "owner") throw new BooksError("Only the Owner can fix a shift.");
  if (!o.reason.trim()) throw new BooksError("Say why the shift is fixed.");
  if (!isDbId(id)) throw new BooksError("Shift not found.");
  const [r] = await db.select().from(schema.bookRecords).where(and(eq(schema.bookRecords.id, id), eq(schema.bookRecords.kind, SHIFT)));
  if (!r) throw new BooksError("Shift not found.");
  const a = Date.parse(o.clockIn);
  const b = Date.parse(o.clockOut);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) throw new BooksError("Clock out must be after clock in.");
  const details = { ...r.details, clockIn: new Date(a).toISOString(), clockOut: new Date(b).toISOString() };
  await db.update(schema.bookRecords).set({ details, status: "done", startsOn: nyDate(new Date(a)), endsOn: nyDate(new Date(b)) }).where(eq(schema.bookRecords.id, id));
  await bookAudit(s.userId, "shift_fixed", "book_record", id, { before: { clockIn: r.details.clockIn, clockOut: r.details.clockOut ?? null }, after: { clockIn: details.clockIn, clockOut: details.clockOut }, reason: o.reason.trim().slice(0, 200) });
}

/** Shifts between two New York dates, with worked minutes. */
export async function shifts(from: string, to: string, now = new Date()) {
  const rows = await db.select().from(schema.bookRecords).where(and(eq(schema.bookRecords.kind, SHIFT), gte(schema.bookRecords.startsOn, from), lte(schema.bookRecords.startsOn, to)));
  return rows
    .map((r) => ({ id: r.id, staffId: Number(r.details.staffId), name: r.title, day: r.startsOn!, clockIn: r.details.clockIn, clockOut: r.details.clockOut ?? null, breaks: breaksOf(r.details), minutes: workedMinutes(r.details, now), open: r.status === "open" }))
    .sort((a, b) => a.clockIn.localeCompare(b.clockIn));
}

/** "Name: 5%" or "Item: Person: 30%" lines. */
export function parseRateLines(v: string, parts: 2 | 3): { rows: { keys: string[]; percent: number }[]; error: string | null } {
  const rows: { keys: string[]; percent: number }[] = [];
  for (const line of v.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) {
    const bits = line.split(":").map((x) => x.trim());
    const pct = Number((bits[bits.length - 1] ?? "").replace("%", ""));
    if (bits.length !== parts || bits.slice(0, -1).some((b) => !b) || !Number.isFinite(pct) || pct < 0 || pct > 100)
      return { rows: [], error: parts === 2 ? `Write each line like Sarah: 5%. Not understood: ${line.slice(0, 40)}` : `Write each line like Castle: Moshe: 30%. Not understood: ${line.slice(0, 40)}` };
    rows.push({ keys: bits.slice(0, -1), percent: pct });
  }
  return rows.length > 30 ? { rows: [], error: "Up to 30 lines." } : { rows, error: null };
}

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
const ownerOnly = async () => (await (await import("@/lib/auth")).currentStaff())?.role === "owner";

async function itemLines(from: string, to: string) {
  const orders = await db.select({ id: schema.orders.id, day: schema.orders.eventDate, staffId: schema.orders.createdByStaffId, staffName: schema.orders.createdByName, subtotal: schema.orders.subtotalCents }).from(schema.orders).where(and(gte(schema.orders.eventDate, from), lte(schema.orders.eventDate, to), inArray(schema.orders.status, [...ACTIVE])));
  const ids = orders.map((o) => o.id);
  const items = ids.length
    ? await db.select({ orderId: schema.orderItems.orderId, qty: schema.orderItems.qty, unit: schema.orderItems.unitPriceCents, name: schema.products.name }).from(schema.orderItems).innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId)).where(inArray(schema.orderItems.orderId, ids))
    : [];
  return { orders, items };
}

/** A622: commissions by staff member, on the bookings they took (Owner only; nothing is paid). */
export async function commissionsReport(from: string, to: string, owner?: boolean) {
  const raw = await opt("booksCommissions");
  if (!raw || !(owner ?? (await ownerOnly()))) return null;
  const rates = parseRateLines(raw, 2).rows;
  const { orders } = await itemLines(from, to);
  const names = new Map((await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers)).map((u) => [u.id, u.name]));
  return rates.map((r) => {
    const mine = orders.filter((o) => norm(o.staffId ? names.get(o.staffId) : o.staffName) === norm(r.keys[0]) || norm(o.staffName) === norm(r.keys[0]));
    const sales = mine.reduce((t, o) => t + o.subtotal, 0);
    return { person: r.keys[0], percent: r.percent, bookings: mine.length, salesCents: sales, commissionCents: Math.round((sales * r.percent) / 100) };
  });
}

/** A623: each contractor rule's share of its item's rentals (Owner only; nothing is paid). */
export async function contractorSplitReport(from: string, to: string, owner?: boolean) {
  const raw = await opt("booksContractorSplit");
  if (!raw || !(owner ?? (await ownerOnly()))) return null;
  const rules = parseRateLines(raw, 3).rows;
  const { items } = await itemLines(from, to);
  return rules.map((r) => {
    const mine = items.filter((i) => norm(i.name) === norm(r.keys[0]));
    const rentals = mine.reduce((t, i) => t + i.qty * i.unit, 0);
    return { item: r.keys[0], person: r.keys[1], percent: r.percent, rentals: mine.reduce((t, i) => t + i.qty, 0), rentalCents: rentals, shareCents: Math.round((rentals * r.percent) / 100) };
  });
}

/** A633: each day's clocked hours at each person's rate, shared over that day's items by rental amount (Owner only). */
export async function staffCostPerItem(from: string, to: string, owner?: boolean) {
  if ((await opt("booksStaffItemCost")) !== "on" || !(owner ?? (await ownerOnly()))) return null;
  const rates = new Map((await db.select().from(schema.staffRates)).map((r) => [r.userId, r.hourlyCents]));
  const costByDay = new Map<string, number>();
  for (const s of await shifts(from, to)) costByDay.set(s.day, (costByDay.get(s.day) ?? 0) + Math.round(((rates.get(s.staffId) ?? 0) * s.minutes) / 60));
  const { orders, items } = await itemLines(from, to);
  const dayOf = new Map(orders.map((o) => [o.id, o.day]));
  const byItem = new Map<string, number>();
  let unshared = 0;
  for (const [day, cost] of costByDay) {
    const todays = items.filter((i) => dayOf.get(i.orderId) === day);
    const total = todays.reduce((t, i) => t + i.qty * i.unit, 0);
    if (!total) {
      unshared += cost;
      continue;
    }
    for (const i of todays) byItem.set(i.name, (byItem.get(i.name) ?? 0) + (cost * i.qty * i.unit) / total);
  }
  return { rows: [...byItem.entries()].map(([item, c]) => ({ item, costCents: Math.round(c) })).sort((a, b) => b.costCents - a.costCents), unsharedCents: unshared, totalCents: [...costByDay.values()].reduce((t, c) => t + c, 0) };
}

/** "2026-12-03T09:30" in New York time to an ISO time (empty or unreadable gives ""). */
export function nyLocalToIso(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(v.trim());
  if (!m) return "";
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const ny = new Date(new Date(guess).toLocaleString("en-US", { timeZone: "America/New_York" }));
  const utc = new Date(new Date(guess).toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(guess + (utc.getTime() - ny.getTime())).toISOString();
}

/** Shifts still open from a day before today (someone forgot to clock out), for the Owner to fix with a reason. */
export async function staleOpenShifts(today: string) {
  const rows = await db.select().from(schema.bookRecords).where(and(eq(schema.bookRecords.kind, SHIFT), eq(schema.bookRecords.status, "open")));
  return rows.filter((r) => (r.startsOn ?? today) < today).map((r) => ({ id: r.id, name: r.title, day: r.startsOn!, clockIn: r.details.clockIn })).sort((a, b) => a.day.localeCompare(b.day));
}
