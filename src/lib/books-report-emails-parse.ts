/**
 * Books Spec P3-16: the scheduled report email list (pure, so Books Options can check it). One per line:
 * "pnl, monthly" or "sales-tax, weekly". The names are the report names of the Excel downloads (BOOK_REPORTS in
 * books-reports.ts; a test keeps both lists the same).
 */
export const EMAIL_REPORTS = ["ledger", "pnl", "balance-sheet", "cashflow", "by-item", "by-channel", "expenses", "aging", "sales-tax", "equipment", "1099", "mileage", "payments-received", "by-method", "tax-exempt", "by-category", "refunds", "to-collect", "payouts", "discounts"] as const;
export type EmailReport = (typeof EMAIL_REPORTS)[number];
export type ReportSchedule = { report: EmailReport; every: "weekly" | "monthly" };

export function parseReportEmails(text: string): { list: ReportSchedule[]; error: string | null } {
  const list: ReportSchedule[] = [];
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const row = raw.trim();
    if (!row) continue;
    const [name = "", every = ""] = row.split(",").map((p) => p.trim().toLowerCase());
    if (!(EMAIL_REPORTS as readonly string[]).includes(name)) return { list: [], error: `"${row.slice(0, 40)}": the report name is one of ${EMAIL_REPORTS.join(", ")}.` };
    if (every !== "weekly" && every !== "monthly") return { list: [], error: `"${row.slice(0, 40)}": write weekly or monthly after a comma.` };
    if (list.some((l) => l.report === name && l.every === every)) continue;
    list.push({ report: name as EmailReport, every });
  }
  if (list.length > 10) return { list: [], error: "Up to 10 scheduled reports." };
  return { list, error: null };
}
