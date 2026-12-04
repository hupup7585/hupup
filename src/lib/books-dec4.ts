import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { Cell, Sheet } from "@/lib/xlsx";

/**
 * Books ideas list (Abraham, Dec 4, 2026, "include all options possible ... but turn off"). Every option here is off
 * (today's behavior) until Abraham turns it on in Books Options. Most of the ten items were already built (profit and
 * loss, receipts, bank match, by item, sales tax, year-end package, budget, cash count); these are the missing options:
 * - Books #1 "P&L Percent of Income": the P&L download adds each expense line and the net profit as a percent of income.
 * - Books #2 "Receipt Camera": the receipt field on Add Expense opens the phone's back camera first (or on every file field).
 * - Books #4 "Item Costs by Category": the By Item download splits each item's costs (repairs, cleaning, ...) by expense category.
 * - Books #5 "By Item Order": the By Item download in order of profit, or of profit as a percent of income (today: income).
 * - Books #7 "Vendor List": Reports has a Vendor List download: each supplier, what was bought (categories) and how much.
 * - Books #8 "Year-End PDF": the year-end package adds a PDF summary, or a PDF of every report in it.
 * - Books #10 "Cash by Staff": Payments shows the cash each staff member took in, for the day or until deposited.
 */
const opt = async (key: Parameters<typeof import("@/lib/books-options").booksOptionNow>[0]) => (await (await import("@/lib/books-options")).booksOptionNow(key)).trim();

// ---------- Books #1: P&L percent of income ----------
export async function pnlPercentMode(): Promise<"" | "net" | "all"> {
  const v = await opt("booksPnlPercent");
  return v === "net" || v === "all" ? v : "";
}

/** Percent of income, one decimal ("" when there is no income). */
export const pctOf = (part: number, income: number): string => (income > 0 ? `${(Math.round((part / income) * 1000) / 10).toFixed(1)}%` : "");

/** Adds the percent columns to the P&L sheet: "net" the net profit only; "all" every expense line and the net profit. */
export function withPnlPercent(sheet: Sheet, mode: "" | "net" | "all"): Sheet {
  if (!mode) return sheet;
  const h = sheet.header;
  const incomeAt = h.indexOf("Total income");
  const netAt = h.indexOf("Net profit");
  const expStart = incomeAt + 1;
  const expEnd = h.indexOf("Total expenses"); // the total expenses column included
  const cols = mode === "net" ? [netAt] : [...Array.from({ length: expEnd - expStart + 1 }, (_, k) => expStart + k), netAt];
  return {
    ...sheet,
    header: [...h, ...cols.map((c) => `${h[c]} (% of income)`)],
    rows: sheet.rows.map((r) => {
      const income = Number(r[incomeAt]) || 0;
      return [...r, ...cols.map((c) => pctOf(Number(r[c]) || 0, income))];
    }),
  };
}

// ---------- Books #2: receipt camera ----------
/** "" (today): the file picker (phones offer the camera there too); "expense": Add Expense's receipt opens the camera; "all": every Books file field. */
export async function receiptCameraMode(): Promise<"" | "expense" | "all"> {
  const v = await opt("booksReceiptCamera");
  return v === "expense" || v === "all" ? v : "";
}

// ---------- Books #4 and #5: costs by category and the order of By Item ----------
export async function itemCostsByCategoryOn(): Promise<boolean> {
  return (await opt("booksItemCostCategories")) === "on";
}

export async function byItemOrder(): Promise<"" | "profit" | "margin" | "cost"> {
  const v = await opt("booksByItemOrder");
  return v === "profit" || v === "margin" || v === "cost" ? v : "";
}

type ItemRow = { name: string; incomeCents: number; repairsCents: number; costCents: number; profitCents: number };
/** "" keeps today's order (income, most first). */
export function orderItems<T extends ItemRow>(rows: T[], order: "" | "profit" | "margin" | "cost"): T[] {
  if (!order) return rows;
  const margin = (r: T) => (r.incomeCents > 0 ? r.profitCents / r.incomeCents : -Infinity);
  const key = (r: T) => (order === "profit" ? r.profitCents : order === "margin" ? margin(r) : r.repairsCents);
  return [...rows].sort((a, b) => key(b) - key(a) || a.name.localeCompare(b.name));
}

// ---------- Books #7: vendor list ----------
export async function vendorListMode(): Promise<"" | "vendor" | "category"> {
  const v = await opt("booksRptVendors");
  return v === "vendor" || v === "category" ? v : "";
}

export type VendorRow = { vendor: string; category: string; purchases: number; totalCents: number; first: string; last: string; items: string; openBillsCents: number };

/**
 * Expenses paid in the dates (the books' expense entries with a payee, sales tax payments left out), by supplier, or by
 * supplier and category. Open bills (not paid yet, not void) dated in the range show beside them and are not in the total.
 * Names are matched without regard to capitals or extra spaces; the name shown is the one used most (a tie: the earliest).
 */
export async function vendorList(from: string, to: string, by: "vendor" | "category"): Promise<VendorRow[]> {
  const { isSalesTaxPayment } = await import("@/lib/books-reports");
  const rows = await db
    .select()
    .from(schema.bookEntries)
    .where(and(eq(schema.bookEntries.kind, "expense"), gte(schema.bookEntries.entryDate, from), lte(schema.bookEntries.entryDate, to)))
    .orderBy(asc(schema.bookEntries.entryDate), asc(schema.bookEntries.id));
  const products = new Map((await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products)).map((p) => [p.id, p.name]));
  const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  const m = new Map<string, VendorRow & { itemSet: Set<string>; cats: Set<string> }>();
  const names = new Map<string, Map<string, number>>(); // each supplier's spellings, for every line of it
  const get = (vendor: string, category: string) => {
    const k = by === "vendor" ? norm(vendor) : `${norm(vendor)}\u0000${category}`;
    let r = m.get(k);
    if (!r) m.set(k, (r = { vendor, category, purchases: 0, totalCents: 0, first: "", last: "", items: "", openBillsCents: 0, itemSet: new Set(), cats: new Set() }));
    const n = names.get(norm(vendor)) ?? new Map<string, number>();
    n.set(vendor.trim(), (n.get(vendor.trim()) ?? 0) + 1);
    names.set(norm(vendor), n);
    return r;
  };
  // a correction is a new row with the opposite amounts: the corrected row and its correction both stay out
  const corrected = new Set(rows.filter((e) => e.correctsId != null).map((e) => e.correctsId!));
  for (const e of rows) {
    if (isSalesTaxPayment(e) || e.correctsId != null || corrected.has(e.id)) continue;
    const vendor = (e.party ?? "").trim() || "No vendor written";
    const cat = e.category || "Uncategorized";
    const r = get(vendor, cat);
    r.purchases++;
    r.totalCents += e.amountCents;
    r.cats.add(cat);
    if (e.productId) r.itemSet.add(products.get(e.productId) ?? `Item ${e.productId}`);
    if (!r.first || e.entryDate < r.first) r.first = e.entryDate;
    if (!r.last || e.entryDate > r.last) r.last = e.entryDate;
  }
  const bills = await db
    .select()
    .from(schema.bookBills)
    .where(and(eq(schema.bookBills.status, "open"), gte(schema.bookBills.billDate, from), lte(schema.bookBills.billDate, to)));
  const paid = new Map<number, number>();
  if (bills.length) {
    // bill payments are expense entries with the bill's id (any date)
    for (const p of await db.select({ billId: schema.bookEntries.billId, cents: schema.bookEntries.amountCents }).from(schema.bookEntries).where(inArray(schema.bookEntries.billId, bills.map((b) => b.id)))) paid.set(p.billId!, (paid.get(p.billId!) ?? 0) + p.cents);
  }
  for (const b of bills) {
    const left = b.amountCents - (paid.get(b.id) ?? 0);
    if (left <= 0) continue;
    const r = get(b.vendor.trim() || "No vendor written", b.category || "Uncategorized");
    r.openBillsCents += left;
  }
  return [...m.values()]
    .map(({ itemSet, cats, ...r }) => ({
      ...r,
      vendor: [...names.get(norm(r.vendor))!].sort((a, b) => b[1] - a[1])[0][0], // the spelling used most; a tie keeps the earliest
      category: by === "vendor" ? [...cats].sort().join(", ") : r.category,
      items: [...itemSet].sort().join(", "),
    }))
    .sort((a, b) => b.totalCents - a.totalCents || a.vendor.localeCompare(b.vendor) || a.category.localeCompare(b.category));
}

export function vendorSheet(rows: VendorRow[], by: "vendor" | "category"): Sheet {
  const $ = (c: number) => c / 100;
  return {
    name: "Vendor List",
    header: ["Vendor", by === "vendor" ? "What Was Bought (Categories)" : "Category", "Purchases", "Total Paid", "First", "Last", "Rental Items", "Open Bills (Not in Total)"],
    rows: [
      ...rows.map((r): Cell[] => [r.vendor, r.category, r.purchases, $(r.totalCents), r.first, r.last, r.items, $(r.openBillsCents)]),
      ["Total", "", rows.reduce((t, r) => t + r.purchases, 0), $(rows.reduce((t, r) => t + r.totalCents, 0)), "", "", "", $(rows.reduce((t, r) => t + r.openBillsCents, 0))],
    ],
  };
}

// ---------- Books #8: year-end PDF ----------
export async function yearEndPdfMode(): Promise<"" | "summary" | "all"> {
  const v = await opt("booksYearEndPdf");
  return v === "summary" || v === "all" ? v : "";
}

const fmtCell = (c: Cell) => (c == null ? "" : typeof c === "number" ? (Number.isInteger(c) ? String(c) : c.toFixed(2)) : String(c));

/** A sheet as PDF lines: the header, then each row, "Header: value" pairs, long lines wrapped. */
export function sheetLines(s: Sheet, width = 88): string[] {
  const out: string[] = [];
  const wrap = (t: string) => {
    for (let i = 0; i < Math.max(1, t.length); i += width) out.push((i ? "    " : "") + t.slice(i, i + width));
  };
  out.push(s.name, "");
  if (!s.rows.length) out.push("(nothing in these dates)");
  for (const r of s.rows) {
    const pairs = r.map((c, i) => [s.header[i] ?? "", fmtCell(c)] as const).filter(([, v]) => v !== "");
    wrap(pairs.map(([h, v], i) => (i === 0 || !h ? v : `${h}: ${v}`)).join("  |  "));
  }
  out.push("");
  return out;
}

export async function sheetsPdf(title: string, sheets: Sheet[]): Promise<Buffer> {
  const { receiptPdf } = await import("@/lib/paid-extras");
  return receiptPdf(sheets.flatMap((s) => sheetLines(s)), title);
}

// ---------- Books #10: cash by staff ----------
export async function cashByStaffMode(): Promise<"" | "day" | "open"> {
  const v = await opt("booksCashByStaff");
  return v === "day" || v === "open" ? v : "";
}

/**
 * The cash each staff member took in. "day": the cash entered that day (refunds paid in cash taken off); "open": the
 * cash not deposited yet up to that day (with "Track Cash and Checks Until Deposited" on; else the same as "day").
 * Who took it in is the person who entered the payment; automatic entries show where they came from. Read only.
 */
export async function cashByStaff(day: string, mode: "day" | "open") {
  const { MONEY_IN } = await import("@/lib/books");
  const D = await import("@/lib/books-deposits");
  const from = mode === "open" ? await D.trackDepositsFrom() : null;
  let lines: { createdBy: number | null; method: string | null; cents: number }[];
  let basis: string;
  if (from) {
    lines = (await D.undeposited(from)).filter((e) => e.method === "cash" && e.entryDate <= day).map((e) => ({ createdBy: e.createdBy, method: e.method, cents: e.amountCents }));
    basis = "Cash received and not deposited yet";
  } else {
    const rows = await db.select().from(schema.bookEntries).where(and(eq(schema.bookEntries.entryDate, day), eq(schema.bookEntries.method, "cash")));
    lines = rows
      .filter((e) => MONEY_IN.includes(e.kind as never) || e.kind === "refund")
      .map((e) => ({ createdBy: e.createdBy, method: e.method, cents: e.kind === "refund" ? -e.amountCents : e.amountCents }));
    basis = "Cash received that day";
  }
  const R = await import("@/lib/books-reports");
  const names = await R.recordedByNames(lines.map((l) => l.createdBy));
  const m = new Map<string, { person: string; payments: number; cents: number }>();
  for (const l of lines) {
    const person = R.recordedByLabel({ createdBy: l.createdBy, method: l.method }, names);
    const r = m.get(person) ?? { person, payments: 0, cents: 0 };
    r.payments++;
    r.cents += l.cents;
    m.set(person, r);
  }
  const rows = [...m.values()].sort((a, b) => b.cents - a.cents || a.person.localeCompare(b.person));
  return { rows, totalCents: rows.reduce((t, r) => t + r.cents, 0), basis };
}
