import { ORDER_NUMBER_OFFSET } from "@/lib/order-number-settings";
import { and, eq, gte, ne, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderNumber } from "@/lib/order-number";
import { balanceDueCents } from "@/lib/balance-due";

/**
 * One-time order fixes Abraham approved (Hark, Dec 1, 2026, 10:32 PM ET, Q66 to Q69). They run once, on the live
 * database, during the next live deploy (scripts/data-fixes.ts). Each one first checks the order is as described and
 * changes nothing otherwise (it says why). Nothing is deleted, no card is charged or refunded, no customer is messaged
 * and no payment link is sent. Every change is in the activity log and the Owner gets one email listing what was done.
 */
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
const idOf = (num: number) => num - ORDER_NUMBER_OFFSET;
const APPROVED = "Approved by Abraham (Dec 1, 2026, 10:32 PM ET)";
const BY = { userId: null, name: "the Owner (approved fix)" };

type Fix = { key: string; run: () => Promise<string> };

async function order(num: number) {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, idOf(num)));
  return o ?? null;
}

/** Q66: order 1096, record the $10 card charge of Nov 29, 2026, 7:22 PM; the balance becomes $22.47. No payment link. */
async function q66(): Promise<string> {
  const o = await order(1096);
  if (!o) return "Order 1096: not found, nothing changed.";
  const due = balanceDueCents(o);
  if (due !== 3247) return `Order 1096: not changed. The balance is ${usd(due)}, not $32.47, so the $10 may already be recorded.`;
  await db.transaction(async (tx) => {
    await tx.update(schema.orders).set({ paidCents: sql`${schema.orders.paidCents} + 1000`, paymentMethod: "sola", updatedAt: new Date(), notes: sql`COALESCE(${schema.orders.notes}, '') || ${`$10.00 card charge of Nov 29, 2026, 7:22 PM recorded (${APPROVED}). `}` }).where(and(eq(schema.orders.id, o.id), eq(schema.orders.paidCents, o.paidCents)));
    // a balance is still due: it waits for the rest (Awaiting payment), as a partial charge staff chose
    if (o.status === "NEEDS_ATTENTION") await tx.update(schema.orders).set({ status: "PENDING_PAYMENT", holdExpiresAt: null }).where(eq(schema.orders.id, o.id));
    await tx.insert(schema.auditLog).values({ action: "order.payment_recorded", entityType: "order", entityId: String(o.id), after: { cents: 1000, method: "sola", note: `card charge of Nov 29, 2026, 7:22 PM; ${APPROVED}` } });
  });
  if (o.status === "NEEDS_ATTENTION") await (await import("@/lib/status-history")).explainStatus(o.id, "PENDING_PAYMENT", `$10.00 card charge of Nov 29, 2026, 7:22 PM recorded; $22.47 still due (${APPROVED})`);
  await (await import("@/lib/books")).recordBookingPayment(o.id, 1000, "sola", null, "2026-11-29");
  const after = await order(1096);
  return `Order 1096: $10.00 card charge of Nov 29, 2026, 7:22 PM recorded. Balance now ${usd(after ? balanceDueCents(after) : 2247)}. No payment link was sent.`;
}

/** Q67: cancelled order 1095, take off the $200 "cash" payment (the record only; no refund). */
async function q67(): Promise<string> {
  const o = await order(1095);
  if (!o) return "Order 1095: not found, nothing changed.";
  if (o.status !== "CANCELLED" || o.paidCents < 20000) return `Order 1095: not changed (status ${o.status}, paid ${usd(o.paidCents)}).`;
  const { correctPaidAmount } = await import("@/lib/payment-correct");
  const r = await correctPaidAmount(o.id, o.paidCents - 20000, `the $200.00 "cash" payment removed (${APPROVED})`, BY);
  return `Order 1095: ${r.ok ? `$200.00 "cash" payment removed. Paid now ${usd(o.paidCents - 20000)}.` : `not changed: ${r.message}`}`;
}

/** Q68: order 1082's customer is Gedalye Szegedin; cancelled order 1068's $300 check is void (not a real payment). */
async function q68name(): Promise<string> {
  const o = await order(1082);
  if (!o?.customerId) return "Order 1082: no customer on the order, nothing changed.";
  const [c] = await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId));
  if (!c) return "Order 1082: customer not found, nothing changed.";
  const name = "Gedalye Szegedin";
  if (c.name === name) return "Order 1082: the customer is already Gedalye Szegedin.";
  await db.update(schema.customers).set({ name }).where(eq(schema.customers.id, c.id));
  await db.insert(schema.auditLog).values({ action: "customer.renamed", entityType: "customer", entityId: String(c.id), before: { name: c.name }, after: { name, order: "1082", note: APPROVED } });
  return "Order 1082: customer renamed to Gedalye Szegedin.";
}
async function q68check(): Promise<string> {
  const o = await order(1068);
  if (!o) return "Order 1068: not found, nothing changed.";
  if (o.status !== "CANCELLED" || o.paidCents < 30000) return `Order 1068: not changed (status ${o.status}, paid ${usd(o.paidCents)}).`;
  const { correctPaidAmount } = await import("@/lib/payment-correct");
  const r = await correctPaidAmount(o.id, o.paidCents - 30000, `the $300.00 check is void, it was not a real payment; no refund (${APPROVED})`, BY);
  return `Order 1068: ${r.ok ? `$300.00 check marked void. Paid now ${usd(o.paidCents - 30000)}. No refund, no customer message.` : `not changed: ${r.message}`}`;
}

/**
 * Q69: order 1094's Mutze Shabbos delivery time 7:12 PM becomes the Mutze rule's time (8:10 PM), and every other
 * Mutze Shabbos order from Nov 29, 2026 on is checked the same way. Only the time in the saved text changes (the words
 * around it stay); no customer is messaged.
 */
export function withTime(text: string, time: string): string {
  const all = [...text.matchAll(/\b\d{1,2}(?::\d{2})?\s*[AaPp]\.?\s*[Mm]\b/g)];
  const m = all[all.length - 1];
  return m && m.index !== undefined ? text.slice(0, m.index) + time + text.slice(m.index + m[0].length) : text;
}
async function q69(): Promise<string> {
  const { getSettings } = await import("@/lib/settings");
  const { staffMutze } = await import("@/lib/staff-mutze");
  const s = await getSettings();
  const rows = await db
    .select({ id: schema.orders.id, eventDate: schema.orders.eventDate, deliveryTime: schema.orders.deliveryTime })
    .from(schema.orders)
    .where(and(gte(schema.orders.eventDate, "2026-11-29"), ne(schema.orders.status, "CANCELLED")));
  const lines: string[] = [];
  for (const r of rows) {
    const saturday = new Date(`${r.eventDate}T12:00:00Z`).getUTCDay() === 6;
    const mutze = /mutze\s+shab/i.test(r.deliveryTime ?? "") || r.id === idOf(1094);
    if (!saturday || !mutze || !r.deliveryTime) continue;
    const m = staffMutze(r.eventDate, { ...s, staffMutzeEveryWeek: true } as never);
    if (!m.ok) {
      lines.push(`Order ${orderNumber(r.id)}: not checked (${m.reason})`);
      continue;
    }
    const time = m.deliveryAt.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
    const next = withTime(r.deliveryTime, time);
    if (next === r.deliveryTime) continue;
    await db.update(schema.orders).set({ deliveryTime: next, updatedAt: new Date() }).where(eq(schema.orders.id, r.id));
    await db.insert(schema.auditLog).values({ action: "order.mutze_time_fixed", entityType: "order", entityId: String(r.id), before: { deliveryTime: r.deliveryTime }, after: { deliveryTime: next, note: APPROVED } });
    lines.push(`Order ${orderNumber(r.id)}: Mutze Shabbos delivery time "${r.deliveryTime}" changed to "${next}"`);
  }
  return lines.length ? lines.join("\n") : "Mutze Shabbos orders: none needed a change.";
}

/**
 * P2 = (b) (Abraham, Dec 3, 2026, 8:00 PM ET; "turn it on live"): the billing-address box shows on the card payment
 * link, unchecked by default. Only when it was set to hidden is it put back to shown (unchecked); any other choice is
 * left as the Owner set it. A settings change only (logged); no order, payment or customer is touched.
 */
async function p2BillingBox(): Promise<string> {
  const { getSettings, saveSetting } = await import("@/lib/settings");
  const was = String(((await getSettings()) as Record<string, unknown>).payLinkBillingBox ?? "unchecked");
  if (was !== "hidden") return `Billing-address box on the payment link: already shown (${was}); nothing changed.`;
  await saveSetting("payLinkBillingBox" as never, "unchecked" as never, null, "Abraham's decision P2 (b), Dec 3, 2026");
  return "Billing-address box on the payment link: was hidden, now shown (unchecked by default).";
}

export const DATA_FIXES: Fix[] = [
  { key: "2026-12-01-q66-order-1096", run: q66 },
  { key: "2026-12-01-q67-order-1095", run: q67 },
  { key: "2026-12-01-q68-order-1082-name", run: q68name },
  { key: "2026-12-01-q68-order-1068-check", run: q68check },
  { key: "2026-12-01-q69-mutze-times", run: q69 },
  { key: "2026-12-03-p2-billing-box", run: p2BillingBox },
];

/** Runs each fix that has not run yet; returns what each did. A fix that fails is tried again on the next deploy. */
export async function runDataFixes(fixes: Fix[] = DATA_FIXES): Promise<string[]> {
  const out: string[] = [];
  for (const f of fixes) {
    const [done] = await db.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(eq(schema.auditLog.action, "datafix.done"), eq(schema.auditLog.entityId, f.key))).limit(1);
    if (done) continue;
    try {
      const result = await f.run();
      await db.insert(schema.auditLog).values({ action: "datafix.done", entityType: "datafix", entityId: f.key, after: { result } });
      out.push(result);
    } catch (e) {
      out.push(`${f.key}: failed (${(e as Error).message.slice(0, 200)}); it will be tried again on the next deploy.`);
    }
  }
  if (out.length) {
    const { alertOwner } = await import("@/lib/ops-alerts");
    await alertOwner("approved order fixes applied", `The one-time fixes you approved (Dec 1 and Dec 3, 2026) ran on the live database:\n\n${out.join("\n")}\n\nNo customer was messaged, no card was charged or refunded, and no payment link was sent.`, { type: "datafix", id: "2026-12-01" }).catch(() => false);
  }
  return out;
}
