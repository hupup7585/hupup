import { and, eq, gte } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Books Spec P5-14 (Abraham, Dec 3, 2026): alerts for the Owner on Bookkeeping, Overview (shown, not sent). Books
 * Options, "Alert Amount": empty (today) no alerts; an amount: in the last 7 days, an expense or bill at or over it,
 * a refund at or over it, and any refund that failed or got no clear answer; the cash forecast going below zero in the
 * next 13 weeks (when Planning is on); and a vendor entered again in Books Records with different payment details.
 * Deadlines are the Overview reminders already. Read only.
 */
export type BooksAlert = { kind: string; date: string; label: string; cents: number | null; href: string };

export function parseAlertAmount(v: unknown): number | null {
  const s = String(v ?? "").trim().replace(/[$,]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const c = Math.round(Number(s) * 100);
  return c > 0 ? c : null;
}

export async function alertAmount(): Promise<number | null> {
  return parseAlertAmount(await (await import("@/lib/books-options")).booksOptionNow("booksAlertsOver"));
}

/** How many days back the alerts look: Books Options, empty = 7 (rule R2). */
export async function alertDays(): Promise<number> {
  const { parseDays } = await import("@/lib/books-list-parse");
  return parseDays(await (await import("@/lib/books-options")).booksOptionNow("booksAlertsDays"), 1, 90).days ?? 7;
}

export async function booksAlerts(today: string): Promise<BooksAlert[] | null> {
  const over = await alertAmount();
  // New plan CR-B161 / CR-B165 (Usage Alerts, Off to start): paid services at 50, 75 or 90% of their monthly limit
  const usage = await (await import("@/lib/books-service-costs")).usageAlerts(today);
  if (over === null) return usage.length ? usage : null;
  const { addDaysISO } = await import("@/lib/jewish-calendar");
  const since = addDaysISO(today, -(await alertDays()));
  // Books audit (Dec 3, 2026): the window starts at midnight New York time (it began at midnight UTC, the evening before)
  const sinceAt = (await import("@/lib/payments-daily")).easternMidnight(since);
  const out: BooksAlert[] = [];
  const books = (tab: string) => `/admin/bookkeeping?tab=${tab}`;
  for (const e of await db.select().from(schema.bookEntries).where(gte(schema.bookEntries.entryDate, since))) {
    if (e.correctsId) continue;
    if (e.kind === "expense" && e.amountCents >= over) out.push({ kind: "expense", date: e.entryDate, label: `Large expense: ${e.party ?? e.category ?? "no name"}`, cents: e.amountCents, href: books("expenses") });
    if (e.kind === "refund" && e.amountCents >= over) out.push({ kind: "refund", date: e.entryDate, label: `Large refund${e.orderId ? ` on booking ${e.orderId}` : ""}`, cents: e.amountCents, href: books("refunds") });
  }
  for (const b of await db.select().from(schema.bookBills).where(and(gte(schema.bookBills.billDate, since), eq(schema.bookBills.status, "open"))))
    if (b.amountCents >= over) out.push({ kind: "bill", date: b.billDate, label: `Large bill: ${b.vendor}`, cents: b.amountCents, href: books("bills") });
  const ny = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  for (const r of await db.select().from(schema.orderRefunds).where(gte(schema.orderRefunds.createdAt, sinceAt)))
    if (r.status === "failed" || r.status === "unknown") out.push({ kind: "refund_failed", date: ny(r.createdAt), label: r.status === "failed" ? "A refund failed (never retried by itself)" : "A refund got no clear answer from the card company", cents: r.amountCents, href: `/admin/orders/${r.orderId}` });
  const P = await import("@/lib/books-planning");
  if (await P.planningOn()) {
    const f = await P.cashForecast(today);
    const low = f.weeks.find((w) => w.endCents < 0);
    if (low) out.push({ kind: "forecast", date: low.to, label: `Cash forecast goes below zero in the week of ${low.from}`, cents: low.endCents, href: books("reports") });
  }
  const vendors = await db.select().from(schema.bookRecords).where(eq(schema.bookRecords.kind, "vendor"));
  const seen = new Map<string, (typeof vendors)[number]>();
  for (const v of vendors.sort((a, b) => a.id - b.id)) {
    const k = v.title.trim().replace(/\s+/g, " ").toLowerCase();
    const first = seen.get(k);
    if (first && v.createdAt >= sinceAt && (first.details.terms ?? "") + (first.details.account ?? "") !== (v.details.terms ?? "") + (v.details.account ?? ""))
      out.push({ kind: "vendor", date: ny(v.createdAt), label: `Vendor ${v.title} entered again with different payment details: check it with the vendor by phone`, cents: null, href: books("settings") });
    if (!first) seen.set(k, v);
  }
  out.push(...usage);
  return out.sort((a, b) => b.date.localeCompare(a.date));
}
