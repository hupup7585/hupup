import { and, desc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDaysISO, kinds, localISO } from "@/lib/jewish-calendar";
import { formatMoney } from "@/lib/money";

/**
 * Books deep check B-41 (Dec 3, 2026): the daily money summary to the Owner (Messages and triggers, Owner alerts,
 * "Daily money summary"; Off to start). The daily job runs once a day early in the morning (the Hobby plan allows one
 * run a day), so each email covers the day before: money in by method, refunds, new bookings and their total, balances
 * still due on the next day's deliveries, and tax-exempt bookings with no certificate on file. Never sent on Shabbos
 * or Yom Tov: the next run after sends every day that was held, in one email.
 */
export const DAILY_SUMMARY_ALERT = "daily_money";
const LOG = "books.daily_summary";

// written text says "Shabbos" (capitals style guide)
const longDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).replace(/^Saturday/, "Shabbos");

export async function daySummary(day: string) {
  const { entriesBetween, paymentsByMethod } = await import("@/lib/books-reports");
  const { balanceDueCents } = await import("@/lib/balance-due");
  const byMethod = paymentsByMethod(await entriesBetween(day, day), "day");
  const row = byMethod.rows[0];
  const start = new Date(`${day}T00:00:00-05:00`);
  // the bookings made that day (New York time), cancelled and expired holds left out
  const made = (await db.select({ id: schema.orders.id, status: schema.orders.status, totalCents: schema.orders.totalCents, subtotalCents: schema.orders.subtotalCents, createdAt: schema.orders.createdAt }).from(schema.orders).where(and(gte(schema.orders.createdAt, new Date(start.getTime() - 86_400_000)), lt(schema.orders.createdAt, new Date(start.getTime() + 2 * 86_400_000))))).filter(
    (o) => localISO(o.createdAt) === day && !["CANCELLED", "HOLD_EXPIRED"].includes(o.status),
  );
  const next = addDaysISO(day, 1);
  const due = (await db.select({ id: schema.orders.id, status: schema.orders.status, totalCents: schema.orders.totalCents, subtotalCents: schema.orders.subtotalCents, paidCents: schema.orders.paidCents, refundDueAgainCents: schema.orders.refundDueAgainCents }).from(schema.orders).where(eq(schema.orders.eventDate, next)))
    .filter((o) => !["CANCELLED", "HOLD_EXPIRED"].includes(o.status))
    .map((o) => ({ id: o.id, dueCents: balanceDueCents(o) }))
    .filter((o) => o.dueCents > 0);
  const noCert = await db.select({ id: schema.orders.id, eventDate: schema.orders.eventDate }).from(schema.orders).where(and(eq(schema.orders.taxExempt, true), isNull(schema.orders.exemptFileId), gte(schema.orders.eventDate, day), sql`${schema.orders.status} NOT IN ('CANCELLED', 'HOLD_EXPIRED')`));
  return {
    day,
    byMethod: row ? Object.entries(row.byMethod).map(([method, cents]) => ({ method, cents })) : [],
    refundsCents: row?.refundsCents ?? 0,
    netCents: row?.netCents ?? 0,
    newBookings: made.length,
    newBookingsCents: made.reduce((t, o) => t + (o.totalCents ?? o.subtotalCents), 0),
    dueTomorrow: due,
    noCertificate: noCert,
  };
}

export function summaryText(s: Awaited<ReturnType<typeof daySummary>>, orderNumber: (id: number) => string): string {
  const lines = [`${longDate(s.day)}`, ""];
  lines.push("Money in:");
  if (!s.byMethod.length) lines.push("  None.");
  for (const m of s.byMethod) lines.push(`  ${m.method}: ${formatMoney(m.cents)}`);
  lines.push(`Refunds: ${formatMoney(-s.refundsCents)}`, `Net: ${formatMoney(s.netCents)}`, "");
  lines.push(`New bookings: ${s.newBookings} (${formatMoney(s.newBookingsCents)})`, "");
  lines.push(`Balances still due for the deliveries of ${longDate(addDaysISO(s.day, 1))}:`);
  if (!s.dueTomorrow.length) lines.push("  None.");
  for (const o of s.dueTomorrow) lines.push(`  Order number ${orderNumber(o.id)}: ${formatMoney(o.dueCents)}`);
  lines.push("", "Tax-exempt bookings with no certificate on file:");
  if (!s.noCertificate.length) lines.push("  None.");
  for (const o of s.noCertificate) lines.push(`  Order number ${orderNumber(o.id)} (${o.eventDate})`);
  return lines.join("\n");
}

/** Whether the summary is on (Owner alerts; Off until the Owner turns it on). */
export async function dailySummaryOn(): Promise<boolean> {
  const { loadAlerts, routeOf } = await import("@/lib/owner-alert-routes");
  return routeOf(await loadAlerts(), DAILY_SUMMARY_ALERT).on;
}

/** Called by the daily job. Returns what it did. */
export async function sendDailySummaries(now = new Date()): Promise<{ sent: string[]; held?: string; off?: true }> {
  if (!(await dailySummaryOn())) return { sent: [], off: true };
  const today = localISO(now);
  const k = kinds(today).kinds;
  if (k.has("shabbos") || k.has("yomtov")) return { sent: [], held: today };
  const yesterday = addDaysISO(today, -1);
  const [last] = await db.select({ day: schema.auditLog.entityId }).from(schema.auditLog).where(eq(schema.auditLog.action, LOG)).orderBy(desc(schema.auditLog.entityId)).limit(1);
  let from = last?.day ? addDaysISO(last.day, 1) : yesterday;
  if (from < addDaysISO(today, -7)) from = addDaysISO(today, -7);
  const days: string[] = [];
  for (let d = from; d <= yesterday; d = addDaysISO(d, 1)) days.push(d);
  if (!days.length) return { sent: [] };
  const { config } = await import("@/lib/config");
  const to = config.adminEmail();
  if (!to) return { sent: [] };
  const { orderNumber } = await import("@/lib/order-number");
  const parts = [];
  for (const d of days) parts.push(summaryText(await daySummary(d), orderNumber));
  const subject = days.length === 1 ? `Hup Up Attractions: money summary for ${longDate(days[0])}` : `Hup Up Attractions: money summary for ${longDate(days[0])} to ${longDate(days[days.length - 1])}`;
  const { ownerAlertEmail } = await import("@/lib/owner-alert-routes");
  const r = await ownerAlertEmail("daily_money", to, subject, `${parts.join("\n\n----------\n\n")}\n\n${config.baseUrl()}/admin/bookkeeping`);
  if (!r.sent) return { sent: [] };
  await db.insert(schema.auditLog).values(days.map((d) => ({ action: LOG, entityType: "books", entityId: d, after: { subject } })));
  return { sent: days };
}
