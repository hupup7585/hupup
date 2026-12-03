import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, addEntry, isLocked, salesTaxPeriods, type TaxPeriod } from "@/lib/books";
import { salesTaxSummary } from "@/lib/books-reports";

/**
 * Books deep check B-31 (Dec 3, 2026): for each sales tax return, the tax collected, the tax paid for it (the "Sales tax"
 * payments marked with that period, net of corrections), what is still owed, and whether it was filed (date,
 * confirmation number, amount, who). "Mark as Filed and Paid" records the payment as a "Sales tax" entry with the
 * period and the filing; it moves no money (the return is filed and paid on NY Business Online Services).
 */
export type TaxFiling = typeof schema.bookTaxFilings.$inferSelect;

export async function taxPaidByPeriod(labels: string[]): Promise<Map<string, number>> {
  if (!labels.length) return new Map();
  const rows = await db
    .select({ period: schema.bookEntries.taxPeriod, cents: sql<number>`coalesce(sum(${schema.bookEntries.amountCents}), 0)::int` })
    .from(schema.bookEntries)
    .where(and(eq(schema.bookEntries.kind, "expense"), sql`${schema.bookEntries.category} ~* 'sales tax'`, inArray(schema.bookEntries.taxPeriod, labels)))
    .groupBy(schema.bookEntries.taxPeriod);
  return new Map(rows.map((r) => [r.period!, Number(r.cents)]));
}

export async function taxFilings(labels: string[]): Promise<Map<string, TaxFiling>> {
  if (!labels.length) return new Map();
  const rows = await db.select().from(schema.bookTaxFilings).where(inArray(schema.bookTaxFilings.periodLabel, labels));
  return new Map(rows.map((r) => [r.periodLabel, r]));
}

/** Each period of the year with collected, paid, still owed and the filing (null while not filed). */
export async function taxOwedByPeriod(periods: TaxPeriod[]) {
  const labels = periods.map((p) => p.label);
  const [paid, filed] = await Promise.all([taxPaidByPeriod(labels), taxFilings(labels)]);
  return Promise.all(
    periods.map(async (p) => {
      const collectedCents = (await salesTaxSummary(p.from, p.to)).taxCents;
      const paidCents = paid.get(p.label) ?? 0;
      return { period: p, collectedCents, paidCents, owedCents: collectedCents - paidCents, filing: filed.get(p.label) ?? null };
    }),
  );
}

/** The months of a period that have ended and are not locked yet (offered to lock once the return is filed). */
export async function monthsToLock(p: Pick<TaxPeriod, "from" | "to">, today: string): Promise<string[]> {
  const out: string[] = [];
  for (let m = p.from.slice(0, 7); m <= p.to.slice(0, 7); ) {
    if (m < today.slice(0, 7) && !(await isLocked(`${m}-01`))) out.push(m);
    const [y, mo] = m.split("-").map(Number);
    m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
  }
  return out;
}

export function findTaxPeriod(label: string, year: number, frequency: "quarterly" | "annual" | "monthly"): TaxPeriod | null {
  for (const y of [year, year + 1]) {
    const p = salesTaxPeriods(y, frequency).find((x) => x.label === label);
    if (p) return p;
  }
  return null;
}

export async function markTaxFiled(x: { period: TaxPeriod; filedOn: string; confirmation?: string | null; amountCents: number; method?: string | null }, userId: number | null) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.filedOn)) throw new BooksError("Enter the date it was filed.");
  if (x.filedOn <= x.period.to) throw new BooksError(`A return is filed after its period ends (${x.period.to}).`);
  if (!Number.isInteger(x.amountCents) || x.amountCents < 0) throw new BooksError("Enter the amount paid (0 when nothing was owed).");
  const confirmation = x.confirmation?.trim().slice(0, 80) || null;
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"tax-filed:" + x.period.label}))`);
    const [already] = await tx.select().from(schema.bookTaxFilings).where(eq(schema.bookTaxFilings.periodLabel, x.period.label));
    if (already) throw new BooksError(`${x.period.label} was already marked filed on ${already.filedOn}.`);
    const entry =
      x.amountCents > 0
        ? await addEntry(
            { entryDate: x.filedOn, kind: "expense", category: "Sales tax", amountCents: x.amountCents, method: x.method || "bank", party: "NYS Department of Taxation and Finance", taxPeriod: x.period.label, notes: `Sales tax return ${x.period.label}${confirmation ? `, confirmation ${confirmation}` : ""}`, source: "manual" },
            userId,
            tx,
          )
        : null;
    const [filing] = await tx
      .insert(schema.bookTaxFilings)
      .values({ periodLabel: x.period.label, periodFrom: x.period.from, periodTo: x.period.to, filedOn: x.filedOn, confirmation, amountCents: x.amountCents, entryId: entry?.id ?? null, filedBy: userId })
      .returning();
    await tx.insert(schema.auditLog).values({ userId, action: "books.tax_filed", entityType: "book_tax_filing", entityId: String(filing.id), after: { period: x.period.label, filedOn: x.filedOn, confirmation, amountCents: x.amountCents, entryId: entry?.id ?? null } });
    return filing;
  });
}
