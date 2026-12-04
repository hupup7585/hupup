import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Books Spec P3-16 (Dec 3, 2026): report emails only after the Owner sets them; weekly or monthly, once each. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string; files: string[] }[], fail: false }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (to: string, subject: string, _t: string, att: { filename: string }[] = []) => (mail.fail ? { sent: false } : (mail.sent.push({ to, subject, files: att.map((a) => a.filename) }), { sent: true })),
}));

const bad = vi.hoisted(() => ({ report: "" }));
vi.mock("@/lib/books-reports", async (orig) => {
  const real = await orig<typeof import("@/lib/books-reports")>();
  return { ...real, buildBookReport: async (r: string, f: string, t: string) => { if (r === bad.report) throw new Error("broken report"); return real.buildBookReport(r as never, f, t); } };
});

import { saveSetting } from "@/lib/settings";
import { BOOK_REPORTS } from "@/lib/books-reports";
import { EMAIL_REPORTS, parseReportEmails } from "@/lib/books-report-emails-parse";
import { periodFor, sendScheduledReports } from "@/lib/books-report-emails";

process.env.ADMIN_EMAIL = "owner@example.com";
const at = (iso: string) => new Date(`${iso}T10:30:00Z`); // early morning in New York

describe("Books Spec P3-16: scheduled report emails", () => {
  it("the names are the download report names", () => {
    expect([...EMAIL_REPORTS]).toEqual([...BOOK_REPORTS]);
  });
  it("reads the list; refuses unknown names and missing schedule", () => {
    expect(parseReportEmails("pnl, monthly\nSales-Tax, Weekly\npnl, monthly")).toEqual({ list: [{ report: "pnl", every: "monthly" }, { report: "sales-tax", every: "weekly" }], error: null });
    expect(parseReportEmails("profit, monthly").error).toMatch(/report name is one of/);
    expect(parseReportEmails("pnl").error).toMatch(/weekly or monthly/);
    expect(parseReportEmails("").list).toEqual([]);
  });
  it("periods: last week Sunday to Shabbos; last month", () => {
    expect(periodFor("weekly", "2027-03-08")).toEqual({ from: "2027-02-28", to: "2027-03-06", key: "week-2027-02-28" }); // Monday
    expect(periodFor("weekly", "2027-03-07")).toEqual({ from: "2027-02-28", to: "2027-03-06", key: "week-2027-02-28" }); // Sunday
    expect(periodFor("monthly", "2027-03-01")).toEqual({ from: "2027-02-01", to: "2027-02-28", key: "month-2027-02" });
  });
  it("nothing until set; then each report and period once; failed sends try again; never on Shabbos", async () => {
    expect(await sendScheduledReports(at("2027-03-08"))).toEqual({ sent: [], off: true });
    await saveSetting("booksReportEmails", "pnl, monthly\nsales-tax, weekly");
    expect(await sendScheduledReports(at("2027-03-06"))).toEqual({ sent: [], held: true }); // Shabbos
    expect(await sendScheduledReports(new Date("2027-03-05T23:30:00Z"))).toEqual({ sent: [], held: true }); // Friday 6:30 PM, after candle lighting
    mail.fail = true;
    expect((await sendScheduledReports(at("2027-03-07"))).sent).toEqual([]);
    mail.fail = false;
    expect((await sendScheduledReports(at("2027-03-08"))).sent).toEqual(["pnl:month-2027-02", "sales-tax:week-2027-02-28"]);
    expect(mail.sent.map((m) => [m.to, m.files[0]])).toEqual([
      ["owner@example.com", "hup-up-pnl-2027-02-01-to-2027-02-28.xlsx"],
      ["owner@example.com", "hup-up-sales-tax-2027-02-28-to-2027-03-06.xlsx"],
    ]);
    expect((await sendScheduledReports(at("2027-03-09"))).sent).toEqual([]);
    expect((await sendScheduledReports(at("2027-03-14"))).sent).toEqual(["sales-tax:week-2027-03-07"]);
  });
  it("one report that fails to build does not stop the others; it is tried again next run", async () => {
    await saveSetting("booksReportEmails", "pnl, monthly\nexpenses, monthly");
    bad.report = "pnl";
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await sendScheduledReports(at("2027-04-05"))).sent).toEqual(["expenses:month-2027-03"]);
    err.mockRestore();
    bad.report = "";
    expect((await sendScheduledReports(at("2027-04-06"))).sent).toEqual(["pnl:month-2027-03"]);
  });
  it("is one line in the daily job", () => {
    expect(readFileSync("src/app/api/cron/release-holds/route.ts", "utf8")).toMatch(/runJob\("Scheduled Books report emails"/);
  });
});
