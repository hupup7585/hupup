import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { csvCell } from "@/lib/csv-cell";
import { makeZip } from "@/lib/zip";

/**
 * Books Spec (Abraham, Dec 3, 2026) P5-30: the disaster export. Books Options, "Disaster Export": "" (today) not offered;
 * "on": the Owner can download one zip with every Books table as a CSV file, a data dictionary (each file, its columns
 * and their types, what it holds) and a file list with row counts, so the books can be rebuilt anywhere. Receipt and
 * certificate files themselves are in the Books files backup (listed here by name, not copied). Owner only; logged.
 */
export async function disasterExportOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksDisasterExport")) === "on";
}

const ABOUT: Record<string, string> = {
  book_entries: "Every money movement (income, expenses, refunds, fees), never deleted; corrections are new entries.",
  book_bills: "Bills from vendors.",
  book_invoices: "Invoices, quotes and credit notes.",
  book_bank_lines: "Bank and card statement lines and what each was matched to.",
  book_reconciliations: "Completed statement reconciliations with their snapshot.",
  book_locks: "Locked and reopened months.",
  book_tax_filings: "Sales tax returns marked filed and paid.",
  book_records: "Collection notes, reimbursement requests, insurance, permits.",
  book_files: "Receipts and certificates (names and types only; the files are in the Books files backup).",
  gl_accounts: "Chart of accounts.",
  journal_entries: "General ledger journal entries.",
  journal_lines: "Lines of each journal entry (debits and credits).",
  paid_services: "Paid services register.",
  refund_requests: "Refund requests and the Owner's decisions.",
};

export async function buildDisasterExport(now = new Date()) {
  const tables = ((await db.execute(sql`SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' AND (table_name LIKE 'book\\_%' OR table_name LIKE 'journal\\_%' OR table_name IN ('gl_accounts', 'paid_services', 'refund_requests')) ORDER BY table_name`)).rows as { table_name: string }[]).map((r) => r.table_name);
  const parts: { name: string; data: Buffer }[] = [];
  const dict: string[] = ["Data dictionary: Hup Up Attractions books", `Made ${now.toISOString()}`, ""];
  const list: string[] = ["File list (rows in each file)", ""];
  for (const t of tables) {
    const cols = ((await db.execute(sql`SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ${t} ORDER BY ordinal_position`)).rows as { column_name: string; data_type: string }[]).filter((c) => c.data_type !== "bytea");
    const rows = (await db.execute(sql.raw(`SELECT ${cols.map((c) => `"${c.column_name}"`).join(", ")} FROM "${t}" ORDER BY 1`))).rows as Record<string, unknown>[];
    const cell = (v: unknown) => csvCell(v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v));
    const csv = [cols.map((c) => cell(c.column_name)).join(","), ...rows.map((r) => cols.map((c) => cell(r[c.column_name])).join(","))].join("\r\n");
    parts.push({ name: `${t}.csv`, data: Buffer.from(csv, "utf8") });
    dict.push(`${t}.csv: ${ABOUT[t] ?? "Books table."}`, ...cols.map((c) => `  ${c.column_name} (${c.data_type})`), "");
    list.push(`${t}.csv: ${rows.length}`);
  }
  const zip = makeZip([
    { name: "00 Data Dictionary.txt", data: Buffer.from(dict.join("\n"), "utf8"), date: now },
    { name: "00 File List.txt", data: Buffer.from(list.join("\n"), "utf8"), date: now },
    ...parts.map((p) => ({ ...p, date: now })),
  ]);
  return { zip, tables, fileName: `hupup-books-full-export-${now.toISOString().slice(0, 10)}.zip` };
}
