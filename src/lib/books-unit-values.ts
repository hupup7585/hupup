import { asc, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Website-First p8 (Books plan B8, N13; Dec 3, 2026): item cost, replacement value and repair history, per unit, for
 * the Owner and the accountant (and the insurance list, Complete Rental System A768). Books Options, "Equipment Value
 * and Repairs": "" (today) not shown; "on": Bookkeeping, Reports shows it. Read only. The cost and replacement value
 * are the ones entered on each unit in Admin, Equipment Units; they are never shown on the public website (W p4).
 * Repairs: each time a unit went to maintenance or damaged, with the reason and the day, from the unit's history.
 */
const REPAIR = ["maintenance", "damaged"];

export async function unitValuesOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksUnitValues")) === "on";
}

export async function unitValues() {
  const units = await db.select().from(schema.equipmentUnits).orderBy(asc(schema.equipmentUnits.productId), asc(schema.equipmentUnits.code));
  if (!units.length) return { rows: [], costCents: 0, replacementCents: 0, missingValues: 0 };
  const names = new Map((await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products).where(inArray(schema.products.id, [...new Set(units.map((u) => u.productId))]))).map((p) => [p.id, p.name]));
  const hist = await db.select().from(schema.unitStatusHistory).where(inArray(schema.unitStatusHistory.unitId, units.map((u) => u.id))).orderBy(asc(schema.unitStatusHistory.at));
  const ny = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const rows = units.map((u) => {
    const repairs = hist.filter((h) => h.unitId === u.id && REPAIR.includes(h.toStatus)).map((h) => ({ day: ny(h.at), status: h.toStatus, reason: h.reason ?? "" }));
    return { unitId: u.id, item: names.get(u.productId) ?? "", code: u.code, purchaseDate: u.purchaseDate, costCents: u.purchasePriceCents, replacementCents: u.replacementValueCents, condition: u.condition, status: u.status, repairs };
  });
  return {
    rows,
    costCents: rows.reduce((t, r) => t + (r.costCents ?? 0), 0),
    replacementCents: rows.reduce((t, r) => t + (r.replacementCents ?? 0), 0),
    missingValues: rows.filter((r) => r.replacementCents == null).length,
  };
}
