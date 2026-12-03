import { inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New-plan item A626 (Complete Rental System, Appendix A p44; approved Dec 3, 2026, 2:52 PM ET): driver and worker
 * tips. Books Options "Tip Split" (Owner only): empty (today) tips stay in the books as the business's money, not split.
 * "even": each booking's tips split evenly among the people on it (delivery driver, pickup driver and their helpers);
 * "delivery": all to the delivery driver (and helper, evenly). A report only: nothing is paid, nothing goes to payroll by
 * itself, and no entry changes; the Owner pays tips the way he always does. A cent left over goes to the first person.
 */
export type TipSplitMode = "" | "even" | "delivery";

export async function tipSplitMode(): Promise<TipSplitMode> {
  const v = await (await import("@/lib/books-options")).booksOptionNow("booksTipSplit");
  return v === "even" || v === "delivery" ? v : "";
}

/** Splits cents among people (in order), the leftover cents to the first ones. */
export function splitCents(cents: number, people: number[]): Map<number, number> {
  const m = new Map<number, number>();
  if (!people.length || !cents) return m;
  const base = Math.trunc(cents / people.length);
  let left = cents - base * people.length;
  for (const p of people) {
    const extra = left > 0 ? 1 : left < 0 ? -1 : 0;
    left -= extra;
    m.set(p, (m.get(p) ?? 0) + base + extra);
  }
  return m;
}

type Crew = { deliveryDriverId: number | null; pickupDriverId: number | null; deliveryHelperId: number | null; pickupHelperId: number | null };

export function crewFor(o: Crew, mode: TipSplitMode): number[] {
  const ids = mode === "delivery" ? [o.deliveryDriverId, o.deliveryHelperId] : [o.deliveryDriverId, o.deliveryHelperId, o.pickupDriverId, o.pickupHelperId];
  return [...new Set(ids.filter((x): x is number => typeof x === "number"))];
}

/** Tips per person between two dates (money in less refunds), and the tips on bookings with nobody assigned. */
export async function tipSplitReport(from: string, to: string, mode?: TipSplitMode) {
  const m = mode ?? (await tipSplitMode());
  if (!m) return null;
  const { entriesBetween } = await import("@/lib/books-reports");
  const tips = new Map<number, number>();
  let looseCents = 0;
  for (const e of await entriesBetween(from, to)) {
    const sign = ["income", "deposit", "cancellation_fee"].includes(e.kind) ? 1 : e.kind === "refund" ? -1 : 0;
    const c = sign * (e.tipCents ?? 0);
    if (!c) continue;
    if (!e.orderId) looseCents += c;
    else tips.set(e.orderId, (tips.get(e.orderId) ?? 0) + c);
  }
  const orders = tips.size
    ? await db.select({ id: schema.orders.id, deliveryDriverId: schema.orders.deliveryDriverId, pickupDriverId: schema.orders.pickupDriverId, deliveryHelperId: schema.orders.deliveryHelperId, pickupHelperId: schema.orders.pickupHelperId }).from(schema.orders).where(inArray(schema.orders.id, [...tips.keys()]))
    : [];
  const byOrder = new Map(orders.map((o) => [o.id, o]));
  const perPerson = new Map<number, { cents: number; bookings: number }>();
  for (const [orderId, cents] of tips) {
    const o = byOrder.get(orderId);
    const crew = o ? crewFor(o, m) : [];
    if (!crew.length) {
      looseCents += cents;
      continue;
    }
    for (const [p, c] of splitCents(cents, crew)) {
      const r = perPerson.get(p) ?? { cents: 0, bookings: 0 };
      r.cents += c;
      r.bookings += 1;
      perPerson.set(p, r);
    }
  }
  const names = perPerson.size ? new Map((await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers).where(inArray(schema.adminUsers.id, [...perPerson.keys()]))).map((u) => [u.id, u.name])) : new Map<number, string>();
  const rows = [...perPerson.entries()].map(([id, r]) => ({ staffId: id, name: names.get(id) ?? `Staff ${id}`, ...r })).sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
  return { mode: m, rows, unassignedCents: looseCents, totalCents: rows.reduce((t, r) => t + r.cents, 0) + looseCents };
}
