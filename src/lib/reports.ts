import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import type { Role } from "@/lib/db/schema";
import { listOrders, kpis, channelSplit, leaderboard, recentCalls } from "@/lib/admin-queries";
import { orderNumber } from "@/lib/orders";
import { addDays, daysBetween, todayISO } from "@/lib/dates";
import type { Sheet } from "@/lib/xlsx";
import { likeContains } from "@/lib/filter-params";

/**
 * Every admin list that can be downloaded as a sheet. Adding a report here gives it the
 * "Export to Excel" button (and CSV) automatically. Money columns are Owner-only.
 * Columns only use fields that exist on the live database today.
 */
/** "2026-11-29 21:05" in New York time (deep check 0600 M36: it was UTC). */
export function nyStamp(v: string | Date | null | undefined): string {
  if (!v) return "";
  // Postgres text: "2026-11-29 02:05:00.123+00"
  const d = v instanceof Date ? v : new Date(String(v).replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"));
  if (Number.isNaN(d.getTime())) return String(v).slice(0, 16);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

export type ReportParams = { q?: string; status?: string; from?: string; to?: string };
type Report = { title: string; file: string; roles: Role[]; build: (p: ReportParams) => Promise<Sheet[]> };

const money = (cents: number | null | undefined) => (cents == null ? null : Math.round(cents) / 100);
const rows = async <T>(q: ReturnType<typeof sql>) => (await db.execute(q)).rows as T[];
/** Books deep check B-06 (Dec 3, 2026): a report that reached its row limit says so in a last row (it stopped silently). */
export const capNote = (n: number, cap: number): (string | null)[][] => (n >= cap ? [[`More rows than shown (the first ${cap.toLocaleString("en-US")}): narrow the dates.`]] : []);

const OFF_NOTE = "This report is switched off: turn on Payment Exceptions List in All Settings (Payments).";

export const REPORTS: Record<string, Report> = {
  bookings: {
    title: "Bookings",
    file: "hupup-bookings",
    roles: ["owner"],
    build: async (p) => {
      const list = await listOrders({ q: p.q, status: p.status || "ALL", from: p.from, to: p.to, limit: 10000 });
      return [
        {
          name: "Bookings",
          header: ["Order", "Status", "Channel", "Event date", "Pickup date", "Customer", "Phone", "Address", "Items", "Subtotal ($)", "Paid ($)", "Notes"],
          rows: [...list.map((o) => [orderNumber(o.id), o.status, o.channel, o.event_date, o.pickup_date, o.customer_name, o.customer_phone, o.delivery_address, o.items, money(o.subtotal_cents), money(o.paid_cents), o.notes]), ...capNote(list.length, 10000)],
        },
      ];
    },
  },

  payments: {
    title: "Payments",
    file: "hupup-payments",
    roles: ["owner"],
    build: async (p) => {
      const list = await rows<{ id: number; event_date: string; status: string; name: string | null; phone: string | null; subtotal_cents: number; total_cents: number; paid_cents: number; refunded_cents: number; payment_method: string | null; sola_ref_num: string | null; updated_at: string }>(sql`
        SELECT o.id, o.event_date::text, o.status, c.name, c.phone, o.subtotal_cents, COALESCE(o.total_cents, o.subtotal_cents) AS total_cents, o.paid_cents, o.refunded_cents, o.payment_method, o.sola_ref_num, o.updated_at::text
        FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
        WHERE o.paid_cents > 0
          ${p.from ? sql`AND o.event_date >= ${p.from}::date` : sql``}
          ${p.to ? sql`AND o.event_date <= ${p.to}::date` : sql``}
        ORDER BY o.event_date DESC, o.id DESC LIMIT 10000`);
      return [
        {
          name: "Payments",
          // Deep check A5 (Nov 27, 2026): the balance is the order total (rentals, delivery, services and tax) less what
          // was paid and kept (paid minus refunded); refunds have their own column
          header: ["Order", "Event date", "Status", "Customer", "Phone", "Subtotal ($)", "Total ($)", "Paid ($)", "Refunded ($)", "Balance ($)", "Method", "Sola reference", "Last updated"],
          rows: [...list.map((o) => [orderNumber(o.id), o.event_date, o.status, o.name, o.phone, money(o.subtotal_cents), money(o.total_cents), money(o.paid_cents), money(o.refunded_cents), money(o.total_cents - (o.paid_cents - o.refunded_cents)), o.payment_method, o.sola_ref_num, nyStamp(o.updated_at)]), ...capNote(list.length, 10000)],
        },
      ];
    },
  },

  // Phase plan item 8 (Website-First p9): outstanding balances and the payment exceptions, as sheets. Read only and
  // Owner only; each waits for the Payment Exceptions List switch (Off = today: no rows, the sheet says it is off).
  balances: {
    title: "Outstanding Balances",
    file: "hupup-outstanding-balances",
    roles: ["owner"],
    build: async () => {
      if (!(await (await import("@/lib/payment-exceptions")).paymentExceptionsOn())) return [{ name: "Outstanding Balances", header: ["Note"], rows: [[OFF_NOTE]] }];
      const { moneyToCollect } = await import("@/lib/books-reports");
      const m = await moneyToCollect();
      return [
        {
          name: "Outstanding Balances",
          header: ["Order", "Customer", "Event date", "Status", "Booked or on hold", "Still due ($)"],
          rows: [...m.rows.map((r) => [orderNumber(r.orderId), r.customer, r.eventDate ? String(r.eventDate) : null, r.status, r.onHold ? "On hold" : "Booked", money(r.dueCents)]), ["Total booked", null, null, null, null, money(m.bookedCents)], ["Total on hold", null, null, null, null, money(m.onHoldCents)]],
        },
      ];
    },
  },

  "payment-exceptions": {
    title: "Payment Exceptions",
    file: "hupup-payment-exceptions",
    roles: ["owner"],
    build: async () => {
      const pe = await import("@/lib/payment-exceptions");
      if (!(await pe.paymentExceptionsOn())) return [{ name: "Payment Exceptions", header: ["Note"], rows: [[OFF_NOTE]] }];
      const groups = pe.groupExceptions(await pe.listPaymentExceptions());
      return [
        {
          name: "Payment Exceptions",
          header: ["Kind", "When", "Order", "Amount ($)", "Reference", "What happened"],
          rows: groups.flatMap((g) => g.rows.map((r) => [g.label, nyStamp(r.at), r.orderId !== null ? orderNumber(r.orderId) : null, money(r.amountCents), r.ref, r.note])),
        },
      ];
    },
  },

  customers: {
    title: "Customers",
    file: "hupup-customers",
    roles: ["owner", "secretary"],
    build: async (p) => {
      const like = p.q ? likeContains(p.q) : null; // Extra check HD9: % and _ searched as typed
      const list = await rows<{ name: string | null; phone: string; email: string | null; address: string | null; marketing_opt_in: boolean; sms_opt_out: boolean; orders: number; last_event: string | null; created_at: string }>(sql`
        SELECT c.name, c.phone, c.email, c.address, c.marketing_opt_in, c.sms_opt_out, c.created_at::text,
               (SELECT COUNT(*)::int FROM orders o WHERE o.customer_id = c.id AND o.status <> 'CANCELLED') AS orders,
               (SELECT MAX(o.event_date)::text FROM orders o WHERE o.customer_id = c.id AND o.status <> 'CANCELLED') AS last_event
        FROM customers c
        ${like ? sql`WHERE c.name ILIKE ${like} OR c.phone ILIKE ${like} OR c.email ILIKE ${like}` : sql``}
        ORDER BY c.created_at DESC LIMIT 20000`);
      return [
        {
          name: "Customers",
          header: ["Name", "Phone", "Email", "Address", "Bookings", "Last event date", "Promotional texts", "Replied STOP", "Customer since"],
          rows: list.map((c) => [c.name, c.phone, c.email, c.address, c.orders, c.last_event, c.marketing_opt_in ? "Yes" : "No", c.sms_opt_out ? "Yes" : "No", nyStamp(c.created_at).slice(0, 10)]), // deep check Nov 29 14:58 V17: New York day
        },
      ];
    },
  },

  deliveries: {
    title: "Deliveries and pickups",
    file: "hupup-deliveries",
    roles: ["owner", "secretary"],
    build: async (p) => {
      const from = p.from || todayISO(); // New York date (deep check A15: never the next day after 7-8 PM)
      // Extra check HD9 (Nov 27, 2026): at most one year in one file
      const asked = p.to || addDays(from, 6);
      const to = asked > addDays(from, 366) ? addDays(from, 366) : asked;
      const list = await rows<{ day: string; kind: string; id: number; status: string; delivery_time: string | null; name: string | null; phone: string | null; address: string | null; items: string | null }>(sql`
        SELECT d.day::text, d.kind, o.id, o.status, o.delivery_time, c.name, c.phone, o.delivery_address AS address,
               (SELECT string_agg(oi.qty || ' × ' || pr.name, ', ' ORDER BY oi.id) FROM order_items oi JOIN products pr ON pr.id = oi.product_id WHERE oi.order_id = o.id) AS items
        FROM orders o
        CROSS JOIN LATERAL (VALUES (o.event_date, 'Delivery'), (o.pickup_date, 'Pickup')) d(day, kind)
        LEFT JOIN customers c ON c.id = o.customer_id
        WHERE d.day BETWEEN ${from}::date AND ${to}::date AND o.status IN ('PENDING_PAYMENT','CONFIRMED','DELIVERED','PICKED_UP')
        ORDER BY d.day, d.kind, o.delivery_time NULLS LAST, o.id`);
      return [
        {
          name: "Deliveries and pickups",
          header: ["Date", "Type", "Order", "Status", "Time", "Customer", "Phone", "Address", "Items"],
          rows: list.map((r) => [r.day, r.kind, orderNumber(r.id), r.status, r.delivery_time, r.name, r.phone, r.address, r.items]),
        },
      ];
    },
  },

  calls: {
    title: "Call log",
    file: "hupup-calls",
    roles: ["owner", "secretary"],
    build: async () => {
      const list = await recentCalls(5000);
      return [
        {
          name: "Call log",
          header: ["Started", "Ended", "From", "Caller name", "Outcome", "Status", "Order", "Order status"],
          // Deep check Nov 29 14:58 V17 (M36 rest): New York times (a 9:05 PM call showed as the next day 02:05 UTC)
          rows: list.map((c) => [nyStamp(c.started_at), nyStamp(c.ended_at), c.from_number, c.customer_name, c.outcome, c.status, c.order_id ? orderNumber(c.order_id) : null, c.order_status]),
        },
      ];
    },
  },

  dashboard: {
    title: "Dashboard report",
    file: "hupup-dashboard",
    roles: ["owner"],
    build: async (p) => {
      const to = p.to || todayISO();
      const from = p.from || addDays(to, -29);
      const [k, ch, top] = await Promise.all([kpis(from, to), channelSplit(from, to), leaderboard(from, to, 50)]);
      return [
        {
          name: "Summary",
          header: ["Measure", "Value"],
          rows: [
            ["Period", `${from} to ${to} (${daysBetween(from, to).length} days)`],
            ["Revenue, booked ($)", money(k.revenue)],
            ["Bookings", k.orders],
            ["Paid ($)", money(k.paid)],
            ["Previous period revenue ($)", money(k.prevRevenue)],
            ["Previous period bookings", k.prevOrders],
            ["Awaiting payment (count)", k.pendingCount],
            ["Awaiting payment ($)", money(k.pendingCents)],
            ["Utilization", Math.round(k.utilization * 1000) / 10 + "%"],
          ],
        },
        { name: "By channel", header: ["Channel", "Bookings", "Revenue ($)"], rows: ch.map((r) => [r.channel, r.n, money(r.cents)]) },
        { name: "Top items", header: ["Item", "Category", "Bookings", "Units", "Revenue ($)"], rows: top.map((r) => [r.name, r.category, r.bookings, r.units, money(r.cents)]) },
      ];
    },
  },

  // New plan WF-11-1 (Dec 3, 2026): customers who booked more than once (booked orders only, event dates in the range)
  "repeat-customers": {
    title: "Repeat Customers",
    file: "hupup-repeat-customers",
    roles: ["owner"],
    build: async (p) => {
      const to = p.to || todayISO();
      const from = p.from || addDays(to, -364);
      const list = await rows<{ name: string | null; phone: string; bookings: number; first_event: string; last_event: string; cents: number }>(sql`
        SELECT c.name, c.phone, COUNT(*)::int AS bookings, MIN(o.event_date)::text AS first_event, MAX(o.event_date)::text AS last_event, COALESCE(SUM(o.subtotal_cents),0)::int AS cents
        FROM orders o JOIN customers c ON c.id = o.customer_id
        WHERE o.status IN ('CONFIRMED','DELIVERED','PICKED_UP') AND o.event_date BETWEEN ${from}::date AND ${to}::date
        GROUP BY c.id, c.name, c.phone HAVING COUNT(*) > 1
        ORDER BY COUNT(*) DESC, SUM(o.subtotal_cents) DESC LIMIT 5000`);
      const [all] = await rows<{ n: number }>(sql`SELECT COUNT(DISTINCT o.customer_id)::int AS n FROM orders o WHERE o.status IN ('CONFIRMED','DELIVERED','PICKED_UP') AND o.event_date BETWEEN ${from}::date AND ${to}::date`);
      const share = all?.n ? Math.round((list.length / all.n) * 1000) / 10 : 0;
      return [
        { name: "Summary", header: ["Measure", "Value"], rows: [["From", from], ["To", to], ["Customers who booked", all?.n ?? 0], ["Booked more than once", list.length], ["Share who came back", `${share}%`]] },
        { name: "Repeat Customers", header: ["Customer", "Phone", "Bookings", "First event date", "Last event date", "Rentals ($)"], rows: [...list.map((r) => [r.name, r.phone, r.bookings, r.first_event, r.last_event, money(r.cents)]), ...capNote(list.length, 5000)] },
      ];
    },
  },

  // New plan WF-11-1 (Dec 3, 2026): how much each item was out (unit-days booked / unit-days owned), counted the same
  // way as the Dashboard's utilization (event day up to the day before pickup, booked orders, active items)
  "item-use": {
    title: "Item Use",
    file: "hupup-item-use",
    roles: ["owner"],
    build: async (p) => {
      const to = p.to || todayISO();
      const from = p.from || addDays(to, -29);
      const len = Math.max(1, daysBetween(from, to).length);
      const list = await rows<{ name: string; category: string | null; quantity: number; booked: number }>(sql`
        SELECT p.name, c.name AS category, p.quantity,
          (SELECT COALESCE(SUM(oi.qty),0)::int FROM order_items oi JOIN orders o ON o.id = oi.order_id
             CROSS JOIN LATERAL generate_series(o.event_date::timestamp, GREATEST(o.event_date, o.pickup_date - 1)::timestamp, interval '1 day') d(day)
             WHERE oi.product_id = p.id AND o.status IN ('CONFIRMED','DELIVERED','PICKED_UP') AND d.day::date BETWEEN ${from}::date AND ${to}::date) AS booked
        FROM products p LEFT JOIN categories c ON c.id = p.category_id
        WHERE p.active ORDER BY c.name NULLS LAST, p.name LIMIT 2000`);
      const pct = (b: number, q: number) => (q > 0 ? `${Math.round((b / (q * len)) * 1000) / 10}%` : "");
      return [
        { name: "Item Use", header: ["Item", "Category", "Units owned", "Days in range", "Unit-days booked", "Use (%)"], rows: list.map((r) => [r.name, r.category, r.quantity, len, r.booked, pct(r.booked, r.quantity)]) },
      ];
    },
  },
};

/** The Admin screen each report belongs to (deep check A-03): its download needs that screen's tick. */
export const REPORT_SECTION: Record<string, string> = {
  bookings: "/admin/orders",
  payments: "/admin/bookkeeping",
  balances: "/admin/payments/exceptions",
  "payment-exceptions": "/admin/payments/exceptions",
  customers: "/admin/customers",
  deliveries: "/admin/deliveries",
  calls: "/admin/calls",
  dashboard: "/admin",
  "repeat-customers": "/admin/customers",
  "item-use": "/admin/catalog",
};

export function reportFor(key: string, role: Role): { report: Report } | { error: string; status: number } {
  // Extra check HD8 (Nov 27, 2026): only our own report names ("constructor" and the like used to crash)
  const report = Object.hasOwn(REPORTS, key) ? REPORTS[key] : undefined;
  if (!report) return { error: "Unknown report", status: 404 };
  if (!report.roles.includes(role)) return { error: "You don't have access to this report", status: 403 };
  return { report };
}
