import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { csvCell } from "@/lib/csv-cell";
import { buildXlsx } from "@/lib/xlsx";
import { makeZip } from "@/lib/zip";

/**
 * Books deep check B-42 (Dec 3, 2026): the year-end package for the accountant, one zip: profit and loss by month,
 * the balance sheet on Dec 31, sales tax (summary and each return period), tax-exempt sales, the 1099 list,
 * depreciation, mileage, expenses by category, the ledger, QuickBooks Desktop (IIF) and Online (CSV), and the receipts
 * and certificates of that year's entries and bills. Works for a year with no entries (the reports are empty).
 */
const safe = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 80) || "file";

export async function buildYearEndPackage(year: number, now = new Date()) {
  const R = await import("@/lib/books-reports");
  const { salesTaxPeriods } = await import("@/lib/books");
  const { booksSettings, salesTaxFrequency } = await import("@/lib/books-settings");
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const parts: { name: string; data: Uint8Array }[] = [];
  const xlsx = async (name: string, report: Parameters<typeof R.buildBookReport>[0], f = from, t = to, group: "month" | "quarter" | "year" = "month") => parts.push({ name, data: buildXlsx(await R.buildBookReport(report, f, t, group)) });
  await xlsx(`01 Profit and loss by month ${year}.xlsx`, "pnl");
  await xlsx(`02 Balance sheet ${to}.xlsx`, "balance-sheet");
  await xlsx(`03 Sales tax ${year}.xlsx`, "sales-tax");
  for (const p of salesTaxPeriods(year, salesTaxFrequency(await booksSettings()))) await xlsx(`03 Sales tax return ${safe(p.label)}.xlsx`, "sales-tax", p.from, p.to);
  await xlsx(`04 Tax-exempt sales ${year}.xlsx`, "tax-exempt");
  await xlsx(`05 Staff and contractors 1099 ${year}.xlsx`, "1099");
  await xlsx(`06 Equipment depreciation ${year}.xlsx`, "equipment");
  await xlsx(`07 Mileage ${year}.xlsx`, "mileage");
  await xlsx(`08 Expenses by category ${year}.xlsx`, "expenses");
  await xlsx(`09 Ledger ${year}.xlsx`, "ledger");
  const entries = await R.entriesBetween(from, to);
  const qbNames = R.parseQbAccounts((await import("@/lib/books-options")).booksOption((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>, "booksQuickbooksAccounts")) ?? undefined;
  parts.push({ name: `10 QuickBooks Desktop ${year}.iif`, data: Buffer.from(R.quickbooksIif(entries, qbNames), "utf8") });
  parts.push({ name: `10 QuickBooks Online ${year}.csv`, data: Buffer.from(R.quickbooksCsv(entries).map((r) => r.map((c) => csvCell(c)).join(",")).join("\n"), "utf8") });
  // the year's receipts: files on the entries and bills dated in the year, and the year's tax-exempt certificates
  const files = (await db.execute(sql`
    SELECT f.id, f.name, f.data FROM book_files f WHERE f.id IN (
      SELECT file_id FROM book_entries WHERE file_id IS NOT NULL AND entry_date BETWEEN ${from} AND ${to}
      UNION SELECT file_id FROM book_bills WHERE file_id IS NOT NULL AND bill_date BETWEEN ${from} AND ${to}
      UNION SELECT exempt_file_id FROM orders WHERE exempt_file_id IS NOT NULL AND event_date BETWEEN ${from} AND ${to}
    ) ORDER BY f.id`)).rows as { id: number; name: string; data: Uint8Array }[];
  for (const f of files) parts.push({ name: `11 Receipts/${f.id}-${safe(f.name)}`, data: Buffer.from(f.data) });
  const contents = ["Year-end package " + year + " (Hup Up Attractions)", "", ...parts.map((p) => p.name), "", `Made ${now.toISOString().slice(0, 10)}. Receipts: ${files.length}.`].join("\r\n");
  const zip = makeZip([{ name: "00 Contents.txt", data: Buffer.from(contents, "utf8"), date: now }, ...parts.map((p) => ({ ...p, date: now }))]);
  return { zip, fileName: `hupup-year-end-${year}.zip`, names: ["00 Contents.txt", ...parts.map((p) => p.name)], receipts: files.length };
}
