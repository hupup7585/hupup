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
  // Books #8 (Dec 4, 2026), Books Options "Year-End PDF", off to start: "summary" adds one PDF with the profit and loss
  // and the balance sheet; "all" also adds a PDF beside every Excel report (the receipts and QuickBooks files stay as they are)
  const X = await import("@/lib/books-dec4");
  const pdfMode = await X.yearEndPdfMode();
  const summary: import("@/lib/xlsx").Sheet[] = [];
  const xlsx = async (name: string, report: Parameters<typeof R.buildBookReport>[0], f = from, t = to, group: "month" | "quarter" | "year" = "month") => {
    const sheets = await R.buildBookReport(report, f, t, group);
    parts.push({ name, data: buildXlsx(sheets) });
    if (pdfMode === "all") parts.push({ name: name.replace(/\.xlsx$/, ".pdf"), data: await X.sheetsPdf(`${name.replace(/^\d+ |\.xlsx$/g, "")} (Hup Up Attractions)`, sheets) });
    if (pdfMode === "summary" && (report === "pnl" || report === "balance-sheet") && f === from && t === to) summary.push(...sheets);
  };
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
  if (pdfMode === "summary") parts.push({ name: `12 Year summary ${year}.pdf`, data: await X.sheetsPdf(`Year summary ${year} (Hup Up Attractions)`, summary) });
  const entries = await R.entriesBetween(from, to);
  const qbNames = R.parseQbAccounts((await import("@/lib/books-options")).booksOption((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>, "booksQuickbooksAccounts")) ?? undefined;
  parts.push({ name: `10 QuickBooks Desktop ${year}.iif`, data: Buffer.from(R.quickbooksIif(entries, qbNames, await R.qbDiscounts(entries)), "utf8") });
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

/**
 * Books Spec P5-5 (Dec 3, 2026): the month-end package for the accountant, one zip for a month: profit and loss, the
 * balance sheet on the last day, sales tax, expenses by category, money owed to and by the business (aging), the
 * ledger, refunds, payouts, the bank lines not matched yet, QuickBooks Desktop (IIF) and Online (CSV), and the
 * month's receipts. Books Options, "Month-End Package": "" (today) not offered; "on": Reports offers it.
 */
export async function monthEndOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksMonthEndPackage")) === "on";
}

export async function buildMonthEndPackage(month: string, now = new Date()) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Choose a month like 2026-11.");
  const R = await import("@/lib/books-reports");
  const [y, m] = month.split("-").map(Number);
  const from = `${month}-01`;
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const parts: { name: string; data: Uint8Array }[] = [];
  const xlsx = async (name: string, report: Parameters<typeof R.buildBookReport>[0]) => parts.push({ name, data: buildXlsx(await R.buildBookReport(report, from, to, "month")) });
  await xlsx(`01 Profit and loss ${month}.xlsx`, "pnl");
  await xlsx(`02 Balance sheet ${to}.xlsx`, "balance-sheet");
  await xlsx(`03 Sales tax ${month}.xlsx`, "sales-tax");
  await xlsx(`04 Expenses by category ${month}.xlsx`, "expenses");
  await xlsx(`05 Owed to and by the business ${to}.xlsx`, "aging");
  await xlsx(`06 Refunds ${month}.xlsx`, "refunds");
  await xlsx(`07 Card payouts ${month}.xlsx`, "payouts");
  await xlsx(`08 Ledger ${month}.xlsx`, "ledger");
  const { maskAccountNumbers } = await import("@/lib/books");
  const lines = (await db.execute(sql`SELECT line_date, account, description, amount_cents FROM book_bank_lines WHERE status = 'unmatched' AND line_date BETWEEN ${from} AND ${to} ORDER BY line_date, id`)).rows as { line_date: string; account: string; description: string; amount_cents: number }[];
  parts.push({ name: `09 Bank lines not matched ${month}.xlsx`, data: buildXlsx([{ name: "Not matched", header: ["Date", "Account", "Description", "Amount"], rows: lines.map((l) => [String(l.line_date).slice(0, 10), l.account, maskAccountNumbers(l.description), Number(l.amount_cents) / 100]) }]) });
  const entries = await R.entriesBetween(from, to);
  const qbNames = R.parseQbAccounts((await import("@/lib/books-options")).booksOption((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>, "booksQuickbooksAccounts")) ?? undefined;
  parts.push({ name: `10 QuickBooks Desktop ${month}.iif`, data: Buffer.from(R.quickbooksIif(entries, qbNames, await R.qbDiscounts(entries)), "utf8") });
  parts.push({ name: `10 QuickBooks Online ${month}.csv`, data: Buffer.from(R.quickbooksCsv(entries).map((r) => r.map((c) => csvCell(c)).join(",")).join("\n"), "utf8") });
  const files = (await db.execute(sql`
    SELECT f.id, f.name, f.data FROM book_files f WHERE f.id IN (
      SELECT file_id FROM book_entries WHERE file_id IS NOT NULL AND entry_date BETWEEN ${from} AND ${to}
      UNION SELECT file_id FROM book_bills WHERE file_id IS NOT NULL AND bill_date BETWEEN ${from} AND ${to}
    ) ORDER BY f.id`)).rows as { id: number; name: string; data: Uint8Array }[];
  for (const f of files) parts.push({ name: `11 Receipts/${f.id}-${safe(f.name)}`, data: Buffer.from(f.data) });
  const contents = ["Month-end package " + month + " (Hup Up Attractions)", "", ...parts.map((p) => p.name), "", `Made ${now.toISOString().slice(0, 10)}. Receipts: ${files.length}. Bank lines not matched: ${lines.length}.`].join("\r\n");
  const zip = makeZip([{ name: "00 Contents.txt", data: Buffer.from(contents, "utf8"), date: now }, ...parts.map((p) => ({ ...p, date: now }))]);
  return { zip, fileName: `hupup-month-end-${month}.zip`, names: ["00 Contents.txt", ...parts.map((p) => p.name)], receipts: files.length, unmatched: lines.length };
}
