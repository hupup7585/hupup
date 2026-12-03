import { ORDER_NUMBER_OFFSET } from "@/lib/order-number-settings";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { addDays, daysBetween, startOfWeek } from "@/lib/dates";
import type { OrderStatus, Channel } from "@/lib/db/schema";

/** Statuses that count as real (booked) revenue. */
const BOOKED = sql`o.status IN ('CONFIRMED','DELIVERED','PICKED_UP')`;

type Row = Record<string, unknown>;
const rows = async <T>(q: ReturnType<typeof sql>) => (await db.execute(q)).rows as T[];

/**
 * The period a range is compared with. Deep check Nov 30 06:00 A23: a whole calendar month is compared with the month
 * before and a whole year with the year before (December was compared with Oct 31 - Nov 30, March with Jan 29 - Feb 28);
 * any other range (a week, custom dates) with the same number of days just before it, as before.
 */
export function previousPeriod(from: string, to: string): { prevFrom: string; prevTo: string } {
  const lastOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); // m 1-12
  const [y, m] = [Number(from.slice(0, 4)), Number(from.slice(5, 7))];
  if (from.endsWith("-01-01") && to === `${y}-12-31`) return { prevFrom: `${y - 1}-01-01`, prevTo: `${y - 1}-12-31` };
  if (from.endsWith("-01") && to === lastOfMonth(y, m)) {
    const [py, pm] = m === 1 ? [y - 1, 12] : [y, m - 1];
    return { prevFrom: `${py}-${String(pm).padStart(2, "0")}-01`, prevTo: lastOfMonth(py, pm) };
  }
  const len = daysBetween(from, to).length;
  return { prevFrom: addDays(from, -len), prevTo: addDays(from, -1) };
}

export async function kpis(from: string, to: string, f: import("@/lib/dashboard-filters").DashFilter = {}) {
  const dfx = await import("@/lib/dashboard-filters");
  const fx = dfx.filterSql(f); // WF-4.1-7 (empty = TRUE)
  const rev = dfx.revenueSql(f); // audit: a category filter counts that category's lines only
  const { prevFrom, prevTo } = previousPeriod(from, to);
  const len = daysBetween(from, to).length;
  const [cur] = await rows<{ revenue: number; orders: number; paid: number }>(sql`
    SELECT COALESCE(SUM(${rev}),0)::int AS revenue, COUNT(*)::int AS orders, COALESCE(SUM(o.paid_cents),0)::int AS paid
    FROM orders o WHERE ${BOOKED} AND ${fx} AND o.event_date BETWEEN ${from}::date AND ${to}::date`);
  const [prev] = await rows<{ revenue: number; orders: number }>(sql`
    SELECT COALESCE(SUM(${rev}),0)::int AS revenue, COUNT(*)::int AS orders
    FROM orders o WHERE ${BOOKED} AND ${fx} AND o.event_date BETWEEN ${prevFrom}::date AND ${prevTo}::date`);
  const [pending] = await rows<{ n: number; cents: number }>(sql`
    SELECT COUNT(*)::int AS n, COALESCE(SUM(GREATEST(COALESCE(o.total_cents, o.subtotal_cents) + o.refund_due_again_cents - o.paid_cents, 0)),0)::int AS cents FROM orders o
    WHERE (o.status = 'PENDING_PAYMENT' AND (o.hold_expires_at IS NULL OR o.hold_expires_at > now() OR o.paid_cents > 0))
       -- Deep check Nov 30 03:00 Z21: a part-paid booking in Needs attention (it holds its items) still has money due
       OR (o.status = 'NEEDS_ATTENTION' AND o.paid_cents > 0 AND COALESCE(o.total_cents, o.subtotal_cents) + o.refund_due_again_cents > o.paid_cents)`);
  // Deep check Nov 30 W: what is still due (total less paid), and a part-paid booking stays counted after its link hold
  // ends (it keeps its units, V43), as Awaiting payment
  // Utilization: unit-days booked / unit-days owned in the range.
  const [util] = await rows<{ booked: number; owned: number }>(sql`
    SELECT
      -- Deep check Nov 30 03:00 Z22: each day the unit is out once, from the event day up to the day before pickup (a
      -- same-day pickup is one day; the pickup day never counts against stock), active items only (as "owned")
      (SELECT COALESCE(SUM(oi.qty),0)::int FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id AND p.active
         CROSS JOIN LATERAL generate_series(o.event_date::timestamp, GREATEST(o.event_date, o.pickup_date - 1)::timestamp, interval '1 day') d(day)
         WHERE ${BOOKED} AND d.day::date BETWEEN ${from}::date AND ${to}::date) AS booked,
      (SELECT COALESCE(SUM(quantity),0)::int * ${len} FROM products WHERE active) AS owned`);
  return {
    revenue: cur.revenue,
    orders: cur.orders,
    paid: cur.paid,
    prevRevenue: prev.revenue,
    prevOrders: prev.orders,
    pendingCount: pending.n,
    pendingCents: pending.cents,
    utilization: util.owned ? util.booked / util.owned : 0,
  };
}

export async function todaysRuns(today: string) {
  // Mutze Shabbos after midnight (Abraham, Dec 1, 2026, 4:54 PM ET): a Sunday delivery from midnight until the cut-off
  // counts on the Saturday before, the same rule as every other staff screen
  const { staffDeliveryDay } = await import("@/lib/mutze-night");
  const cutoff = (await (await import("@/lib/settings")).getSettings()).mutzeNightCutoff;
  const next = addDays(today, 1);
  const list = await rows<{ event_date: string; delivery_time: string | null; pickup_date: string; status: OrderStatus }>(sql`
    SELECT o.event_date::text AS event_date, o.delivery_time, o.pickup_date::text AS pickup_date, o.status
    FROM orders o
    WHERE (o.status IN ('CONFIRMED','DELIVERED','PENDING_PAYMENT','NEEDS_ATTENTION') -- HQ1: holds its items
       OR (o.status = 'PICKED_UP' AND o.pickup_date = ${today}::date))
      AND (o.event_date IN (${today}::date, ${next}::date) OR o.pickup_date = ${today}::date)`);
  return {
    deliveries: list.filter((o) => staffDeliveryDay(o.event_date, o.delivery_time, cutoff) === today).length,
    pickups: list.filter((o) => o.pickup_date === today).length,
  };
}

/** Booked revenue by event week: the last few weeks plus upcoming weeks already on the books. */
export async function weeklyRevenue(today: string, weeksBack = 4, weeksAhead = 3) {
  const weeks = weeksBack + 1 + weeksAhead;
  const start = addDays(startOfWeek(today), -7 * weeksBack);
  const end = addDays(start, weeks * 7 - 1);
  const data = await rows<{ week: string; channel: Channel; cents: number }>(sql`
    SELECT date_trunc('week', o.event_date)::date::text AS week, o.channel, SUM(o.subtotal_cents)::int AS cents
    FROM orders o WHERE ${BOOKED} AND o.event_date BETWEEN ${start}::date AND ${end}::date
    GROUP BY 1, 2`);
  const out: { week: string; phone: number; pos: number }[] = [];
  for (let i = 0; i < weeks; i++) {
    const w = addDays(start, i * 7);
    out.push({
      week: w,
      phone: data.find((d) => d.week === w && d.channel === "PHONE")?.cents ?? 0,
      pos: data.find((d) => d.week === w && d.channel === "POS")?.cents ?? 0,
    });
  }
  return out;
}

export async function leaderboard(from: string, to: string, limit = 6, f: import("@/lib/dashboard-filters").DashFilter = {}) {
  const fx = (await import("@/lib/dashboard-filters")).filterSql(f, sql`p.category_id`); // WF-4.1-7
  return rows<{ id: number; name: string; category: string; bookings: number; units: number; cents: number }>(sql`
    SELECT p.id, p.name, c.name AS category, COUNT(DISTINCT o.id)::int AS bookings, SUM(oi.qty)::int AS units,
           SUM(oi.qty * oi.unit_price_cents)::int AS cents
    FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
    JOIN categories c ON c.id = p.category_id
    WHERE ${BOOKED} AND ${fx} AND o.event_date BETWEEN ${from}::date AND ${to}::date
    GROUP BY p.id, p.name, c.name ORDER BY cents DESC LIMIT ${limit}`);
}

export async function channelSplit(from: string, to: string, f: import("@/lib/dashboard-filters").DashFilter = {}) {
  const dfx = await import("@/lib/dashboard-filters");
  const fx = dfx.filterSql(f); // WF-4.1-7
  return rows<{ channel: Channel; n: number; cents: number }>(sql`
    SELECT o.channel, COUNT(*)::int AS n, SUM(${dfx.revenueSql(f)})::int AS cents FROM orders o
    WHERE ${BOOKED} AND ${fx} AND o.event_date BETWEEN ${from}::date AND ${to}::date GROUP BY 1`);
}

export type OrderListRow = {
  id: number;
  /** Mutze Shabbos after midnight (Dec 1, 2026): the Orders list shows such a delivery under the Saturday */
  delivery_time?: string | null;
  /** Placed By (Nov 30, 2026) */
  created_by_staff_id?: number | null;
  created_by_role?: string | null;
  created_by_name?: string | null;
  caller_phone?: string | null;
  offer_discount_cents?: number | null;
  offer_note?: string | null;
  status: OrderStatus;
  channel: Channel;
  event_date: string;
  pickup_date: string;
  subtotal_cents: number;
  /** Items + delivery + tax (null for orders not priced yet) */
  total_cents: number | null;
  paid_cents: number;
  payment_result: string | null;
  refunded_cents: number;
  /** A765: a refund added back to the balance (owed again) */
  refund_due_again_cents?: number | null;
  payment_result_at: string | null;
  unit_not_verified: boolean;
  card_last4: string | null;
  stripe_payment_id: string | null;
  sola_ref_num: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  delivery_address: string | null;
  items: string | null;
  created_at: string;
  hold_expires_at: string | null;
  notes: string | null;
};

export async function listOrders(filters: { q?: string; status?: string; /** Q70: cancelled orders too */ showCancelled?: boolean; from?: string; to?: string; limit?: number; soonestFirst?: boolean; /** Placed By (Nov 30, 2026): web, phone, owner, staff:<id>, none */ placedBy?: string; /** Audit (Dec 3, 2026): the Dashboard filters (WF-4.1-7), so its Download CSV holds the same orders */ dash?: import("@/lib/dashboard-filters").DashFilter; /** CR-4: only the archived orders (Show Archived; only while orderArchiveOn is on) */ showArchived?: boolean }) {
  const { cleanFilters, likeContains } = await import("@/lib/filter-params");
  const f = cleanFilters(filters); // Extra check HD8: an unknown status or a bad date is ignored, never a crash
  const conds = [sql`TRUE`];
  if (f.status === "OPEN") conds.push(sql`o.status IN ('PENDING_PAYMENT','CONFIRMED','DELIVERED')`);
  // Q70 (Abraham, Dec 1, 2026, 10:32 PM ET): cancelled orders are left out of the default list (never deleted); "Show
  // Cancelled" (or a search) brings them back. Abandoned phone carts stay hidden under "All" either way.
  else if (f.status === "ALL" || !f.status) conds.push(filters.showCancelled || f.q ? sql`NOT (o.status = 'CANCELLED' AND o.customer_id IS NULL)` : sql`o.status <> 'CANCELLED'`);
  // Card statuses (Abraham, Dec 2, 2026, 3:01 PM ET): the same rules as src/lib/card-status-of.ts
  else if (f.status === "CARD_APPROVED") conds.push(sql`o.payment_result = 'card_approved' AND o.status IN ('HOLD','PENDING_PAYMENT','ON_HOLD') AND o.paid_cents <= 0`);
  else if (f.status === "CARD_DECLINED") conds.push(sql`o.payment_result = 'declined' AND o.status IN ('HOLD','PENDING_PAYMENT','ON_HOLD') AND o.paid_cents <= 0`);
  else if (f.status === "ORDER_CONFIRMED") conds.push(sql`o.payment_result = 'approved' AND o.status = 'CONFIRMED' AND o.sola_ref_num IS NOT NULL AND o.sola_ref_num <> ''`);
  else conds.push(sql`o.status = ${f.status}`);
  if (f.from) conds.push(sql`o.event_date >= ${f.from}::date`);
  // Mutze Shabbos after midnight (Abraham, Dec 1, 2026, 4:54 PM ET): the list shows a Sunday delivery from midnight until
  // the cut-off under the Saturday before, so a date filter reads one day further and keeps each order by that staff day
  if (f.to) conds.push(sql`o.event_date <= ${addDays(f.to, 1)}::date`);
  // Placed By (Abraham, Nov 30, 2026, 10:49 PM ET): Website, Phone Line, the Owner, one staff member, or not recorded
  const pb = filters.placedBy ?? "";
  if (pb === "web") conds.push(sql`o.channel = 'WEB'`);
  else if (pb === "phone") conds.push(sql`o.channel = 'PHONE'`);
  else if (pb === "owner") conds.push(sql`o.channel = 'POS' AND o.created_by_role = 'owner' AND o.created_by_staff_id IS NULL`);
  else if (pb === "none") conds.push(sql`o.channel = 'POS' AND o.created_by_role IS NULL`);
  else if (/^staff:\d{1,9}$/.test(pb)) conds.push(sql`o.channel = 'POS' AND o.created_by_staff_id = ${Number(pb.slice(6))}`);
  if (f.q) {
    const like = likeContains(f.q); // Extra check HD9: % and _ are searched as typed
    const digits = f.q.replace(/\D/g, "");
    // An order number (up to 7 digits) only; a 10-digit phone number used to overflow the id and crash the page
    const orderNo = digits.length >= 1 && digits.length <= 7 ? Number(digits) - ORDER_NUMBER_OFFSET : 0;
    // A phone number however it is typed: 8457990925, 845-799-0925, (845) 799-0925, 7990925 (Admin bugs 1 and 7, Nov 24, 2026)
    const { phoneQueryDigits } = await import("@/lib/phone-search");
    const pd = phoneQueryDigits(f.q);
    const phoneDigits = pd && pd.length >= 3 ? pd : digits.length >= 4 ? digits.replace(/^1(?=\d{10}$)/, "") : "";
    const { phoneMatchSql } = await import("@/lib/phone-search-sql");
    // Nov 25, 2026: phone digits match the start, the local start or the last 4 only (never the middle), on the customer's
    // phone and the order's text number
    conds.push(sql`(c.name ILIKE ${like} OR o.delivery_address ILIKE ${like}
      ${phoneDigits ? sql`OR ${phoneMatchSql(sql`c.phone`, phoneDigits)} OR ${phoneMatchSql(sql`o.text_phone`, phoneDigits)}` : sql`OR c.phone ILIKE ${like}`}
      ${orderNo > 0 ? sql`OR o.id = ${orderNo}` : sql``})`);
  }
  if (filters.dash) {
    // the Dashboard's own rules: booked orders only, by the plain event day, then its filters
    conds.push(BOOKED, (await import("@/lib/dashboard-filters")).filterSql(filters.dash));
    if (f.from) conds.push(sql`o.event_date >= ${f.from}::date`);
    if (f.to) conds.push(sql`o.event_date <= ${f.to}::date`);
  }
  // New plan CR-4 (migration 0174): archived orders are left out while orderArchiveOn is on (Off = every order, today)
  const arch = await import("@/lib/order-archive");
  conds.push(arch.archiveListSql(await arch.orderArchiveOn(), Boolean(filters.showArchived)));
  const where = sql.join(conds.map((c) => sql`(${c})`), sql` AND `);
  const limit = f.limit ?? 200;
  const list = await rows<OrderListRow>(sql`
    SELECT o.id, o.status, o.channel, o.event_date::text, o.pickup_date::text, o.subtotal_cents, o.total_cents, o.paid_cents,
           o.payment_result, o.payment_result_at::text, o.card_last4, o.stripe_payment_id, o.sola_ref_num, o.refunded_cents, o.refund_due_again_cents, o.delivery_address, o.unit_not_verified, o.created_at::text, o.hold_expires_at::text, o.notes, o.offer_discount_cents, o.offer_note, o.tax_exempt, o.exempt_file_id,
           o.created_by_staff_id, o.created_by_role, o.created_by_name, o.delivery_time,
           (SELECT s.from_number FROM call_sessions s WHERE s.call_sid = o.call_sid LIMIT 1) AS caller_phone,
           c.name AS customer_name, c.phone AS customer_phone,
           (SELECT string_agg(oi.qty || ' × ' || p.name, ', ' ORDER BY oi.id) FROM order_items oi
              JOIN products p ON p.id = oi.product_id WHERE oi.order_id = o.id) AS items
    FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
    WHERE ${where}
    ORDER BY ${filters.soonestFirst ? sql`o.event_date ASC, o.id ASC` : sql`o.event_date DESC, o.id DESC`}
    LIMIT ${f.from || f.to ? limit + 50 : limit}`);
  if (!f.from && !f.to) return list;
  const { staffDeliveryDay } = await import("@/lib/mutze-night");
  const cutoff = (await (await import("@/lib/settings")).getSettings()).mutzeNightCutoff;
  return list
    .filter((o) => {
      const d = staffDeliveryDay(o.event_date, o.delivery_time, cutoff);
      return (!f.from || d >= f.from) && (!f.to || d <= f.to);
    })
    .slice(0, limit);
}

/** Q70: how many cancelled orders (not abandoned carts) the default list leaves out. */
export async function hiddenCancelledCount(raw: { from?: string; to?: string }) {
  const { cleanFilters } = await import("@/lib/filter-params");
  const f = cleanFilters(raw);
  const conds = [sql`o.status = 'CANCELLED' AND o.customer_id IS NOT NULL`];
  const arch = await import("@/lib/order-archive"); // CR-4: archived ones are counted under Show Archived instead
  conds.push(arch.archiveListSql(await arch.orderArchiveOn(), false));
  if (f.from) conds.push(sql`o.event_date >= ${f.from}::date`);
  if (f.to) conds.push(sql`o.event_date <= ${f.to}::date`);
  const r = await rows<{ n: number }>(sql`SELECT count(*)::int AS n FROM orders o WHERE ${sql.join(conds.map((c) => sql`(${c})`), sql` AND `)}`);
  return Number(r[0]?.n ?? 0);
}

/** How many abandoned phone carts (cancelled, never given a customer) "All" leaves out (Admin bug 2, Nov 24, 2026). */
export async function abandonedCartCount(raw: { from?: string; to?: string }) {
  const { cleanFilters } = await import("@/lib/filter-params");
  const f = cleanFilters(raw); // deep check Nov 29 14:58 V10: from=2026-13-45 gave a 500
  const conds = [sql`o.status = 'CANCELLED' AND o.customer_id IS NULL`];
  if (f.from) conds.push(sql`o.event_date >= ${f.from}::date`);
  if (f.to) conds.push(sql`o.event_date <= ${f.to}::date`);
  const r = await rows<{ n: number }>(sql`SELECT count(*)::int AS n FROM orders o WHERE ${sql.join(conds.map((c) => sql`(${c})`), sql` AND `)}`);
  return Number(r[0]?.n ?? 0);
}

export async function runsForDay(day: string) {
  // Mutze Shabbos after midnight (Abraham, Dec 1, 2026, 4:54 PM ET): a Sunday delivery from midnight until the cut-off is
  // the Saturday before's run: read the next day's deliveries too, then keep each delivery on its staff day
  const { addDays } = await import("@/lib/dates");
  const { staffDeliveryDay, staffTimeSortKey } = await import("@/lib/mutze-night");
  const cutoff = (await (await import("@/lib/settings")).getSettings()).mutzeNightCutoff;
  const next = addDays(day, 1);
  const all = await rows<{
    id: number; kind: "delivery" | "pickup"; status: OrderStatus; delivery_time: string | null; event_date: string;
    customer_name: string | null; customer_phone: string | null; delivery_address: string | null; items: string | null;
  }>(sql`
    SELECT o.id, k.kind, o.status, o.event_date::text AS event_date,
           o.delivery_time, c.name AS customer_name, c.phone AS customer_phone, o.delivery_address,
           (SELECT string_agg(oi.qty || ' × ' || p.name, ', ' ORDER BY oi.id) FROM order_items oi
              JOIN products p ON p.id = oi.product_id WHERE oi.order_id = o.id) AS items
    FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
    -- Deep check A19 (Nov 27, 2026): an order delivered and picked up the same day is on the day twice (both runs)
    JOIN (VALUES ('delivery'), ('pickup')) AS k(kind)
      ON (k.kind = 'delivery' AND o.event_date IN (${day}::date, ${next}::date)) OR (k.kind = 'pickup' AND o.pickup_date = ${day}::date)
    -- Extra check HQ1 (Nov 27, 2026): a "Needs attention" order holds its items (usually part-paid): it is on the day too
    WHERE (o.status IN ('PENDING_PAYMENT','CONFIRMED','DELIVERED','PICKED_UP','NEEDS_ATTENTION'))
    ORDER BY k.kind, o.delivery_time NULLS LAST, o.id`);
  // deliveries by time; an after-midnight Mutze Shabbos time comes after the Saturday's other times
  // (deliveries first, as before; pickups keep their order: the sort is stable)
  const at = (r: (typeof all)[number]) => (r.kind === "delivery" ? staffTimeSortKey(r.event_date, r.delivery_time, cutoff) : 10000);
  return all.filter((r) => r.kind === "pickup" || staffDeliveryDay(r.event_date, r.delivery_time, cutoff) === day).sort((a, b) => at(a) - at(b));
}

export async function recentCalls(limit = 100, q?: string) {
  // Search by number however it is typed, or by name (Abraham, Nov 24, 2026)
  const { phoneQueryDigits } = await import("@/lib/phone-search");
  const t = q?.trim() ?? "";
  const pd = phoneQueryDigits(t);
  const { phoneMatchSql } = await import("@/lib/phone-search-sql");
  const { likeContains } = await import("@/lib/filter-params");
  const where = !t ? sql`` : pd ? sql`WHERE ${phoneMatchSql(sql`s.from_number`, pd)}` : sql`WHERE s.data->>'name' ILIKE ${likeContains(t)}`; // Admin bug 1
  return rows<Row & {
    call_sid: string; from_number: string | null; order_id: number | null; status: string; outcome: string;
    started_at: string; ended_at: string | null; customer_name: string | null; order_status: OrderStatus | null; subtotal_cents: number | null;
    rang: { label: string; phone: string; line: string; at: number }[] | null; answered_by: string | null; answered_at: string | null; first_ring_at: string | null; recording_text: string | null;
  }>(sql`
    SELECT s.call_sid, s.from_number, s.order_id, s.status, s.outcome, s.started_at::text, s.ended_at::text,
           s.data->>'name' AS customer_name, o.status AS order_status, o.subtotal_cents,
           s.data->'rang' AS rang, s.data->>'answeredBy' AS answered_by, s.data->>'answeredAt' AS answered_at, s.data->>'firstRingAt' AS first_ring_at, s.data->>'recordingText' AS recording_text
    FROM call_sessions s LEFT JOIN orders o ON o.id = s.order_id
    ${where}
    ORDER BY s.started_at DESC LIMIT ${limit}`);
}

/** Staff holds (Nov 26, 2026) that cover this day (delivery day through pickup day), still on, for the Calendar. */
export async function staffHoldsForDay(day: string) {
  return rows<{ id: number; hold_expires_at: Date | string; customer_name: string | null; items: string | null; event_date: string }>(sql`
    SELECT o.id, o.hold_expires_at, c.name AS customer_name, o.event_date::text,
           (SELECT string_agg(oi.qty || ' × ' || p.name, ', ' ORDER BY oi.id) FROM order_items oi
              JOIN products p ON p.id = oi.product_id WHERE oi.order_id = o.id) AS items
    FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
    WHERE o.status = 'ON_HOLD' AND o.hold_expires_at > now()
      AND ${day}::date BETWEEN o.event_date AND COALESCE(o.pickup_date, o.event_date)
    ORDER BY o.hold_expires_at, o.id`);
}
