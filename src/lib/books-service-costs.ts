import { isDbId } from "@/lib/db-id";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New-plan items approved Dec 3, 2026, 2:52 PM ET (Complete Rental System p18 and p21), on top of the Paid Services
 * register (src/lib/paid-services.ts). Read and record only: nothing here signs up, buys, upgrades or changes a service.
 *  - CR-B161 / CR-B165 "Usage Alerts": for each paid service, its monthly limit (a spend limit in dollars or a quota in
 *    its own unit: texts, minutes, orders) and whether it is billed for the live site, the test site or both. Each
 *    month's usage is typed in (or read from Twilio when that option is on). An alert shows at each level reached
 *    (Books Options "Usage Alert Levels", empty = 50, 75 and 90 percent), on Overview and in the Books alerts, before the
 *    limit is hit. A monthly usage review is marked done by the Owner (logged).
 *  - CR-B164 "Cost Approval Packets": per paid service, the base fee, the rate per order, the free tier, the monthly
 *    cost at 100, 500 and 1,000 orders a month, overage, cancellation and privacy, on one printable card.
 * Kept in Books Records (kinds service_meter, service_usage, usage_review) and the Activity log.
 */
const METER = "service_meter";
const USAGE = "service_usage";
const REVIEW = "usage_review";
export const ORDER_SCENARIOS = [100, 500, 1000] as const;
export const BILLED_FOR = { both: "Live and Test Sites Together", production: "Live Site Only", development: "Test Site Only" } as const;
export type BilledFor = keyof typeof BILLED_FOR;

export async function usageAlertsOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksUsageAlerts")) === "on";
}
export async function costPacketsShown(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksCostPackets")) === "shown";
}

/** "50, 75, 90" → [50, 75, 90] (1 to 100, up to 5 levels, sorted). Empty = 50, 75, 90. */
export function parseLevels(v: string): { levels: number[]; error: string | null } {
  const t = v.trim();
  if (!t) return { levels: [50, 75, 90], error: null };
  const parts = t.split(/[\s,%]+/).filter(Boolean);
  const nums = parts.map(Number);
  if (parts.length > 5 || nums.some((n) => !Number.isInteger(n) || n < 1 || n > 100)) return { levels: [], error: "Write up to 5 whole percents from 1 to 100, like 50, 75, 90." };
  return { levels: [...new Set(nums)].sort((a, b) => a - b), error: null };
}

export type Meter = { serviceId: number; unit: string; limit: number; baseCents: number; perOrderCents: number; freeOrders: number; billedFor: BilledFor; privacy: string };

const num = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/[$,]/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

async function meterRows() {
  return db.select().from(schema.bookRecords).where(and(eq(schema.bookRecords.kind, METER), eq(schema.bookRecords.status, "open")));
}

export async function meters(): Promise<Meter[]> {
  return (await meterRows()).map((r) => ({
    serviceId: Number(r.details.serviceId),
    unit: String(r.details.unit ?? "dollars"),
    limit: num(r.details.limit),
    baseCents: Math.round(num(r.details.baseCents)),
    perOrderCents: Math.round(num(r.details.perOrderCents)),
    freeOrders: Math.round(num(r.details.freeOrders)),
    billedFor: (String(r.details.billedFor ?? "both") in BILLED_FOR ? String(r.details.billedFor ?? "both") : "both") as BilledFor,
    privacy: String(r.details.privacy ?? ""),
  }));
}

async function guard() {
  const { BooksError } = await import("@/lib/books");
  if (!(await usageAlertsOn()) && !(await costPacketsShown())) throw new BooksError("Usage alerts and cost packets are off. Books Options turns them on.");
  return BooksError;
}

/** The limit and cost details of one paid service (Owner only). */
export async function saveMeter(m: Meter, s: { role: string; userId: number | null }) {
  const BooksError = await guard();
  if (s.role !== "owner") throw new BooksError("Only the Owner can change the paid services.");
  if (!isDbId(m.serviceId)) throw new BooksError("Service not found.");
  const [svc] = await db.select().from(schema.paidServices).where(eq(schema.paidServices.id, m.serviceId));
  if (!svc) throw new BooksError("Service not found.");
  if (!(m.billedFor in BILLED_FOR)) throw new BooksError("Choose which site it is billed for.");
  for (const n of [m.limit, m.baseCents, m.perOrderCents, m.freeOrders]) if (!Number.isFinite(n) || n < 0) throw new BooksError("Enter amounts of zero or more.");
  const details = { serviceId: String(m.serviceId), unit: (m.unit.trim() || "dollars").slice(0, 30), limit: String(m.limit), baseCents: String(m.baseCents), perOrderCents: String(m.perOrderCents), freeOrders: String(m.freeOrders), billedFor: m.billedFor, privacy: m.privacy.trim().slice(0, 300) };
  const old = (await meterRows()).find((r) => Number(r.details.serviceId) === m.serviceId);
  if (old) await db.update(schema.bookRecords).set({ details }).where(eq(schema.bookRecords.id, old.id));
  else await db.insert(schema.bookRecords).values({ kind: METER, title: `Limits for ${svc.name}`, details, createdBy: s.userId });
  const { bookAudit } = await import("@/lib/books");
  await bookAudit(s.userId, "service_meter_saved", "paid_service", m.serviceId, { before: old?.details ?? null, after: details });
}

/** One month's usage of a service (typed in; the newest for that month counts). */
export async function recordUsage(o: { serviceId: number; month: string; used: number; userId: number | null }) {
  const { BooksError, bookAudit } = await import("@/lib/books");
  if (!(await usageAlertsOn())) throw new BooksError("Usage alerts are off. Books Options, Usage Alerts, turns them on.");
  if (!/^\d{4}-\d{2}$/.test(o.month)) throw new BooksError("Enter the month like 2026-12.");
  if (!isDbId(o.serviceId)) throw new BooksError("Service not found.");
  if (!Number.isFinite(o.used) || o.used < 0) throw new BooksError("Enter the usage as a number of zero or more.");
  const [svc] = await db.select().from(schema.paidServices).where(eq(schema.paidServices.id, o.serviceId));
  if (!svc) throw new BooksError("Service not found.");
  const [r] = await db.insert(schema.bookRecords).values({ kind: USAGE, title: `${svc.name} usage ${o.month}`, details: { serviceId: String(o.serviceId), month: o.month, used: String(o.used) }, startsOn: `${o.month}-01`, createdBy: o.userId }).returning();
  await bookAudit(o.userId, "service_usage_recorded", "paid_service", o.serviceId, { month: o.month, used: o.used, recordId: r.id });
  return r;
}

export async function usageFor(month: string): Promise<Map<number, number>> {
  const rows = (await db.select().from(schema.bookRecords).where(eq(schema.bookRecords.kind, USAGE))).filter((r) => r.details.month === month).sort((a, b) => a.id - b.id);
  const m = new Map<number, number>();
  for (const r of rows) m.set(Number(r.details.serviceId), num(r.details.used));
  return m;
}

export type UsageRow = { serviceId: number; name: string; unit: string; used: number | null; limit: number; percent: number | null; level: number | null; billedFor: BilledFor };

/** Every service with a limit: its usage this month, the percent of its limit and the highest alert level reached. */
export async function usageReport(month: string): Promise<UsageRow[]> {
  const { levels } = parseLevels(await (await import("@/lib/books-options")).booksOptionNow("booksUsageAlertLevels"));
  const used = await usageFor(month);
  const names = new Map((await db.select({ id: schema.paidServices.id, name: schema.paidServices.name }).from(schema.paidServices)).map((s) => [s.id, s.name]));
  return (await meters())
    .filter((m) => m.limit > 0 && names.has(m.serviceId))
    .map((m) => {
      const u = used.get(m.serviceId) ?? null;
      const percent = u === null ? null : Math.round((u / m.limit) * 1000) / 10;
      const level = percent === null ? null : ([...levels].reverse().find((l) => percent >= l) ?? null);
      return { serviceId: m.serviceId, name: names.get(m.serviceId)!, unit: m.unit, used: u, limit: m.limit, percent, level, billedFor: m.billedFor };
    });
}

/** The usage alerts for the Books alerts (empty while Usage Alerts is off). */
export async function usageAlerts(today: string) {
  if (!(await usageAlertsOn())) return [];
  const month = today.slice(0, 7);
  return (await usageReport(month))
    .filter((r) => r.level !== null)
    .map((r) => ({ kind: "usage", date: today, label: `${r.name} has used ${r.percent}% of its monthly limit (${r.used} of ${r.limit} ${r.unit}; alert at ${r.level}%)`, cents: null, href: "/admin/bookkeeping?tab=settings" }));
}

/** CR-B165: the Owner marks the month's usage review done (once a month; logged). */
export async function markReviewed(month: string, s: { role: string; userId: number | null }) {
  const { BooksError, bookAudit } = await import("@/lib/books");
  if (!(await usageAlertsOn())) throw new BooksError("Usage alerts are off. Books Options, Usage Alerts, turns them on.");
  if (s.role !== "owner") throw new BooksError("Only the Owner marks the usage review done.");
  if (!/^\d{4}-\d{2}$/.test(month)) throw new BooksError("Enter the month like 2026-12.");
  if (await reviewedOn(month)) throw new BooksError(`The usage review for ${month} is already marked done.`);
  await db.insert(schema.bookRecords).values({ kind: REVIEW, title: `Usage review ${month}`, details: { month }, startsOn: `${month}-01`, status: "done", decidedBy: s.userId, decidedAt: new Date(), createdBy: s.userId });
  await bookAudit(s.userId, "usage_review_done", "book", 0, { month });
}

export async function reviewedOn(month: string): Promise<Date | null> {
  const [r] = (await db.select().from(schema.bookRecords).where(eq(schema.bookRecords.kind, REVIEW))).filter((x) => x.details.month === month);
  return r ? (r.decidedAt ?? r.createdAt) : null;
}

/** CR-B164: the monthly cost at a number of orders: base fee plus the rate for each order over the free tier. */
export function costAtOrders(m: Pick<Meter, "baseCents" | "perOrderCents" | "freeOrders">, orders: number): number {
  return m.baseCents + Math.max(0, orders - m.freeOrders) * m.perOrderCents;
}

/** "100, 500, 1000" → [100, 500, 1000] (1 to 1,000,000 orders, up to 5, sorted). Empty = 100, 500, 1,000. */
export function parseScenarios(v: string): { scenarios: number[]; error: string | null } {
  if (!v.trim()) return { scenarios: [...ORDER_SCENARIOS], error: null };
  const n = v.split(",").map((x) => Number(x.trim().replace(/_/g, "")));
  if (n.length > 5 || n.some((x) => !Number.isInteger(x) || x < 1 || x > 1_000_000)) return { scenarios: [...ORDER_SCENARIOS], error: "Write up to 5 whole numbers of orders, like 100, 500, 1000." };
  return { scenarios: [...new Set(n)].sort((a, b) => a - b), error: null };
}

export async function costPackets() {
  const scen = parseScenarios(await (await import("@/lib/books-options")).booksOptionNow("booksCostScenarios")).scenarios;
  const ms = new Map((await meters()).map((m) => [m.serviceId, m]));
  return (await db.select().from(schema.paidServices)).map((s) => {
    const m = ms.get(s.id) ?? null;
    return {
      id: s.id,
      name: s.name,
      plan: s.plan,
      price: s.price,
      baseCents: m?.baseCents ?? s.monthlyCents ?? 0,
      perOrderCents: m?.perOrderCents ?? 0,
      freeOrders: m?.freeOrders ?? 0,
      scenarios: scen.map((n) => ({ orders: n, cents: costAtOrders({ baseCents: m?.baseCents ?? s.monthlyCents ?? 0, perOrderCents: m?.perOrderCents ?? 0, freeOrders: m?.freeOrders ?? 0 }, n) })),
      overage: s.overage,
      cancellation: s.cancellation,
      privacy: m?.privacy ?? "",
      billedFor: m?.billedFor ?? "both",
      status: s.status,
    };
  });
}
