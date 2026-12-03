import { asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, bookAudit, parseMoney } from "@/lib/books";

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

/**
 * Q10 (built, Abraham's choice): who enters replacement values. Books Options "Who Enters Equipment Values": empty
 * (today) only when a unit is added in Equipment Units; "owner": the Owner can also paste a list here; "office": anyone
 * allowed to add and correct Books entries can. Each line: "unit code: replacement value" or "unit code: replacement
 * value, cost". Every line is checked before anything is saved; each change is in the Activity log with before and after.
 */
export async function unitValuesWho(): Promise<"" | "owner" | "office"> {
  const v = await (await import("@/lib/books-options")).booksOptionNow("booksUnitValuesWho");
  return v === "owner" || v === "office" ? v : "";
}

export function parseUnitValueLines(text: string): { lines: { code: string; replacementCents: number; costCents: number | null }[]; error: string | null } {
  const lines: { code: string; replacementCents: number; costCents: number | null }[] = [];
  const raw = String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!raw.length) return { lines, error: "Write one unit a line, like BH-01: 2500.00, 1800.00." };
  if (raw.length > 500) return { lines, error: "Up to 500 units at a time." };
  const seen = new Set<string>();
  for (const l of raw) {
    // the cost comes after a comma and a space (a comma inside a number, like 2,500.00, stays part of it)
    const m = /^([^:]{1,40}):\s*(.+?)(?:,\s+(.+))?$/.exec(l);
    const rep = m ? parseMoney(m[2].trim()) : null;
    const cost = m?.[3] ? parseMoney(m[3].trim()) : null;
    if (!m || rep === null || rep < 0 || (m[3] && (cost === null || cost < 0))) return { lines: [], error: `"${l.slice(0, 60)}": write it like BH-01: 2500.00, 1800.00 (the cost is optional).` };
    const code = m[1].trim();
    if (seen.has(code.toLowerCase())) return { lines: [], error: `Unit ${code} is listed twice.` };
    seen.add(code.toLowerCase());
    lines.push({ code, replacementCents: rep, costCents: m[3] ? cost : null });
  }
  return { lines, error: null };
}

export async function setUnitValues(text: string, userId: number | null): Promise<number> {
  const p = parseUnitValueLines(text);
  if (p.error) throw new BooksError(p.error);
  const units = await db.select().from(schema.equipmentUnits);
  const byCode = new Map(units.map((u) => [u.code.trim().toLowerCase(), u]));
  const unknown = p.lines.filter((l) => !byCode.has(l.code.toLowerCase())).map((l) => l.code);
  if (unknown.length) throw new BooksError(`No unit with the code ${unknown.slice(0, 10).join(", ")}. Nothing was saved.`);
  let n = 0;
  for (const l of p.lines) {
    const u = byCode.get(l.code.toLowerCase())!;
    const after = { replacementValueCents: l.replacementCents, ...(l.costCents !== null ? { purchasePriceCents: l.costCents } : {}) };
    if (u.replacementValueCents === after.replacementValueCents && (l.costCents === null || u.purchasePriceCents === l.costCents)) continue;
    await db.update(schema.equipmentUnits).set(after).where(eq(schema.equipmentUnits.id, u.id));
    await bookAudit(userId, "unit_value_set", "equipment_unit", u.id, { before: { replacementValueCents: u.replacementValueCents, purchasePriceCents: u.purchasePriceCents }, after });
    n++;
  }
  return n;
}
