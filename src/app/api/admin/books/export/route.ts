import { csvCell } from "@/lib/csv-cell";
import { isValidISO, todayISO } from "@/lib/dates";
import { currentStaff } from "@/lib/auth";
import { bookAudit, canExportBooks, canUseBooks } from "@/lib/books";
import { BOOK_REPORTS, buildBookReport, entriesBetween, quickbooksCsv, quickbooksIif, quickbooksJournalRows, type BookReport } from "@/lib/books-reports";
import { XLSX_MIME, buildXlsx, type Cell } from "@/lib/xlsx";

export const dynamic = "force-dynamic";

// Deep check Nov 29 14:58 V9 (U11 / T24 rest): only a real date (2026-02-31 gave a 500)
const iso = (v: string | null, d: string) => (v && isValidISO(v) ? v : d);

/** GET /api/admin/books/export?report=&from=&to=&group=&format=xlsx|csv|qbo|iif (Owner only). */
export async function GET(req: Request) {
  const s = await currentStaff();
  // new plan EA-3 (reauthOn, Off): Books downloads ask for the password again when the last proof is too old
  const reauth = s ? await (await import("@/lib/reauth")).reauthRedirect(s, req) : null;
  if (reauth) return reauth;
  // Books deep check B-01: downloads need "Books: download reports" (the Owner always)
  if (!s || !(await canUseBooks(s)) || !(await canExportBooks(s))) return new Response("Not allowed", { status: 403 });
  const u = new URL(req.url);
  const report = (u.searchParams.get("report") ?? "ledger") as BookReport;
  // item 71 (Dec 2, 2026): the Owner's own bookkeeping reports ("custom-<id>"), Excel or CSV
  const own = report.startsWith("custom-") ? (await import("@/lib/custom-book-reports")).customBookReports((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).find((r) => r.on && `custom-${r.id}` === report) : undefined;
  // Books plan B10 (Dec 3, 2026): the new plan reports, each only while its Books Options switch shows it
  const P = await import("@/lib/books-plan-exports");
  const plan = !own && P.isPlanReport(report) ? report : null;
  if (!BOOK_REPORTS.includes(report) && !own && !plan) return new Response("Unknown report", { status: 400 });
  await (await import("@/lib/export-audit")).logExport(s.userId, `books:${report}`, Object.fromEntries(new URL(req.url).searchParams)); // D23
  // Deep check A15 (Nov 27, 2026): today in New York (on Dec 31 evening the year was already the next one)
  const today = todayISO();
  const from = iso(u.searchParams.get("from"), `${today.slice(0, 4)}-01-01`);
  const to = iso(u.searchParams.get("to"), today);
  const group = (["month", "quarter", "year"].includes(u.searchParams.get("group") ?? "") ? u.searchParams.get("group") : "month") as "month";
  // Books deep check B-32: Payments by method by day or week (the Payments tab)
  const payGroup = (["day", "week"].includes(u.searchParams.get("group") ?? "") ? u.searchParams.get("group") : undefined) as "day" | undefined;
  const format = u.searchParams.get("format") ?? "xlsx";
  const name = `hup-up-${report}-${from}-to-${to}`;
  await bookAudit(s.userId, "export", "report", report, { from, to, format });
  // Books deep check B-18: the Owner's QuickBooks account names (nothing changed = the same file as before)
  const qbNames = (await import("@/lib/books-reports")).parseQbAccounts((await import("@/lib/books-options")).booksOption((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>, "booksQuickbooksAccounts")) ?? undefined;
  if (format === "qbj") {
    const ents = await entriesBetween(from, to);
    const j = quickbooksJournalRows(ents, qbNames, await (await import("@/lib/books-reports")).qbDiscounts(ents)); // Q12
    const xlsx = buildXlsx([{ name: "Journal", header: j.header, rows: j.rows as Cell[][] }]);
    return new Response(new Uint8Array(xlsx), { headers: { "Content-Type": XLSX_MIME, "Content-Disposition": `attachment; filename="${name}-quickbooks-online-journal.xlsx"`, "Cache-Control": "no-store" } });
  }
  if ((own || plan) && (format === "qbo" || format === "iif")) return new Response("This report downloads as Excel or CSV.", { status: 400 });
  if (format === "qbo") {
    const body = quickbooksCsv(await entriesBetween(from, to)).map((r) => r.map((c) => csvCell(c)).join(",")).join("\n");
    return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}-quickbooks-online.csv"`, "Cache-Control": "no-store" } });
  }
  if (format === "iif") {
    const ents = await entriesBetween(from, to);
    return new Response(quickbooksIif(ents, qbNames, await (await import("@/lib/books-reports")).qbDiscounts(ents)), { headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": `attachment; filename="${name}-quickbooks-desktop.iif"`, "Cache-Control": "no-store" } });
  }
  const planSheets = plan ? await P.planReport(plan, from, to, today) : null;
  if (plan && !planSheets) return new Response("This report is turned off (Books Options).", { status: 404 });
  const sheets = planSheets ? planSheets : own ? await (await import("@/lib/custom-book-reports")).buildCustomBookReport(own, from, to, group) : await buildBookReport(report, from, to, group, payGroup);
  if (format === "csv") {
    const body = sheets.map((sh) => [sh.header, ...sh.rows].map((r) => r.map(csvCell).join(",")).join("\n")).join("\n\n");
    return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"`, "Cache-Control": "no-store" } });
  }
  // Books Spec P1-8: the Excel file says its method on a last "About" sheet (CSV files stay exactly as before)
  // Books Spec P5-4: also the report, the time it was made (New York) and the filters used
  const filters = [...u.searchParams.entries()].filter(([k]) => !["report", "from", "to", "format"].includes(k)).map(([k, v]) => `${k}: ${v}`);
  const madeAt = new Date().toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
  const about = {
    name: "About",
    header: ["About this report"],
    rows: [
      [await (await import("@/lib/books-basis")).basisLine()],
      [`${await (await import("@/lib/books-basis")).profileLine()}, ${from} to ${to}, made ${today}`],
      [`Report: ${report}. Made ${madeAt} (New York time).`],
      [filters.length ? `Filters: ${filters.join("; ")}` : "Filters: none"],
    ],
  };
  return new Response(new Uint8Array(buildXlsx([...sheets, about])), { headers: { "Content-Type": XLSX_MIME, "Content-Disposition": `attachment; filename="${name}.xlsx"`, "Cache-Control": "no-store" } });
}
