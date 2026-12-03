import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Card order statuses (Abraham, Wed Dec 2, 2026, 3:01 PM ET), for every card payment through Sola: the website, a
 * payment link, the Admin New booking card page (all come back from Sola's card page to /paid) and the phone (PhonePay).
 *
 *  - "Card Approved": Sola returned approved, but the sale is not found in Sola's own records yet. Nothing is counted
 *    as paid and nothing is booked: the order keeps its status and its items stay held (no units assigned). The
 *    approved amount shows on the order page. The hold is kept at least cardApprovedKeepMinutes (default 60).
 *  - "Order Confirmed": the sale is found in Sola's records (Sola's signed notice with the PIN, or Sola's transaction
 *    report by its reference, read by the 5-minute Sola watch, the order checks and the release check), for Sola's own
 *    amount: Paid and Confirmed, units assigned and the confirmation text and email exactly as before.
 *  - "Card Declined": the card was declined. No payment is recorded. An Admin New booking order stays On hold; a
 *    payment-link order gets payDeclineMinutes more (default 10) on its hold, once per link. Never confirmed.
 *
 * A "Card Approved" order still not found in Sola's records when its hold ends is never released: it is marked Needs
 * staff attention and the Owner is emailed to check it in Sola (staff words only).
 *
 * The three names are in the Owner's words: Settings > Wording, Order status names (status.CARD_APPROVED,
 * status.CARD_DECLINED, status.ORDER_CONFIRMED).
 */
export { CARD_APPROVED, CARD_WAITING, cardStatusOf, type CardStatus } from "@/lib/card-status-of";
import { CARD_APPROVED, CARD_WAITING } from "@/lib/card-status-of";
const waiting = (st: string) => (CARD_WAITING as readonly string[]).includes(st);

/** Minutes an order marked Card Approved stays held while Sola's records are checked (1 to 240, default 60). */
export function keepMinutesOf(s: Record<string, unknown>): number {
  const n = Math.floor(Number(s.cardApprovedKeepMinutes ?? 60));
  return Number.isFinite(n) && n >= 1 && n <= 240 ? n : 60;
}

export type CardApprovedInfo = { cents: number | null; ref: string; at: string; source: string };

/**
 * Sola returned approved (the customer or staff back from Sola's card page with an approved result, after the order
 * was checked in Sola's report and the sale was not found yet). Marks the waiting days of this booking Card Approved,
 * keeps their hold, and logs it. Never counts money, never books, never confirms. Returns the days marked.
 */
export async function markCardApproved(orderId: number, a: { ref: string; cents: number | null; source: string; now?: Date; ip?: string | null; userAgent?: string | null; fetcher?: typeof fetch }): Promise<number[]> {
  const ref = a.ref.trim();
  if (!/^\d{1,20}$/.test(ref)) return [];
  const now = a.now ?? new Date();
  const { refsSeen } = await import("@/lib/sola-confirm");
  if ((await refsSeen([ref])).has(ref)) return []; // already counted: Order Confirmed
  const { getPaymentGroup } = await import("@/lib/orders");
  const group = await getPaymentGroup(orderId);
  if (!group) return [];
  const ids = group.orders.filter((d) => waiting(d.order.status) && d.order.paidCents <= 0).map((d) => d.order.id);
  if (!ids.length) return [];
  // the same approval seen again (the customer reloads the page) changes nothing
  const seen = await db.execute(sql`SELECT 1 FROM audit_log WHERE action = 'payment.card_approved' AND after->>'solaRef' = ${ref} LIMIT 1`);
  if (seen.rows.length) return [];
  const st = (await (await import("@/lib/settings")).getSettings()) as Record<string, unknown>;
  const who = { ip: a.ip?.slice(0, 100) ?? null, userAgent: a.userAgent?.slice(0, 300) ?? null };
  // Payments deep check Dec 2 item 3: the /paid link carries the pay link's own token, so a made-up Sola reference could
  // hold the items again and again. (b) at most cardApprovedMaxPerOrder different references per booking (0 = no limit,
  // today); (a) with cardApprovedVerifyRef on, only a reference Sola itself knows, approved, for this booking's invoice
  const allIds = group.orders.map((d) => d.order.id);
  const max = Math.floor(Number(st.cardApprovedMaxPerOrder ?? 0));
  if (Number.isFinite(max) && max > 0) {
    const used = await db.execute(sql`SELECT COUNT(DISTINCT after->>'solaRef')::int AS n FROM audit_log WHERE action = 'payment.card_approved' AND entity_type = 'order' AND entity_id IN (${sql.join(allIds.map((i) => sql`${String(i)}`), sql`, `)})`);
    if (Number((used.rows[0] as { n: number } | undefined)?.n ?? 0) >= max) {
      await db.insert(schema.auditLog).values({ action: "payment.card_approved_refused", entityType: "order", entityId: String(orderId), after: { solaRef: ref, reason: `more than ${max} Card Approved reference(s) on this booking`, source: a.source, ...who } });
      return [];
    }
  }
  if (st.cardApprovedVerifyRef === true || st.cardApprovedVerifyRef === "true") {
    const { invoiceFor } = await import("@/lib/sola");
    const invoices = new Set(allIds.map((i) => invoiceFor(i).toUpperCase()));
    const t = await solaTransactionByRef(ref, a.fetcher).catch((e: Error) => ({ error: e.message }) as const);
    const ok = t && !("error" in t) && t.approved && t.invoice !== null && invoices.has(t.invoice.trim().toUpperCase());
    if (!ok) {
      const reason = !t ? "Sola does not know this reference" : "error" in t ? `Sola could not be checked (${t.error})` : !t.approved ? "not approved in Sola" : "Sola has it on another invoice";
      await db.insert(schema.auditLog).values({ action: "payment.card_approved_refused", entityType: "order", entityId: String(orderId), after: { solaRef: ref, reason, source: a.source, ...who } });
      return [];
    }
  }
  const keep = keepMinutesOf(st);
  const until = new Date(now.getTime() + keep * 60_000);
  await db
    .update(schema.orders)
    .set({
      paymentResult: CARD_APPROVED,
      paymentResultAt: now,
      updatedAt: now,
      holdExpiresAt: sql`GREATEST(COALESCE(${schema.orders.holdExpiresAt}, ${until}), ${until})`,
    })
    .where(and(inArray(schema.orders.id, ids), sql`${schema.orders.paidCents} <= 0`));
  const cents = a.cents !== null && Number.isInteger(a.cents) && a.cents > 0 && a.cents <= 10_000_000 ? a.cents : null;
  for (const id of ids)
    await db.insert(schema.auditLog).values({ action: "payment.card_approved", entityType: "order", entityId: String(id), after: { solaRef: ref, cents, source: a.source, keepMinutes: keep, ...who, note: "Sola returned approved; not found in Sola's records yet. Nothing counted as paid until it is." } });
  // Sola auto-match (Abraham, Dec 3, 2026): the scheduler tries it again every 5 minutes while the order is Card Approved
  const { armWake } = await import("@/lib/wake-flags");
  await armWake("card-approved", new Date(now.getTime() + 5 * 60_000), { earliest: true }).catch(() => undefined);
  return ids;
}

/** The latest Card Approved on this order (for the order page), or null. */
export async function cardApprovedInfo(orderId: number): Promise<CardApprovedInfo | null> {
  const [r] = await db
    .select({ after: schema.auditLog.after, at: schema.auditLog.createdAt })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "payment.card_approved"), eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId))))
    .orderBy(sql`${schema.auditLog.id} DESC`)
    .limit(1);
  if (!r) return null;
  const a = (r.after ?? {}) as { solaRef?: string; cents?: number | null; source?: string };
  return { cents: typeof a.cents === "number" ? a.cents : null, ref: String(a.solaRef ?? ""), at: r.at.toISOString(), source: String(a.source ?? "") };
}

/**
 * Release check: of these orders about to be released, the ones still Card Approved (Sola said approved, the sale is
 * not in Sola's records) are never released: they become Needs staff attention, with a note, and the Owner is emailed.
 * Returns those ids.
 */
export async function holdUnverifiedApprovals(orderIds: number[]): Promise<number[]> {
  if (!orderIds.length) return [];
  // Sola auto-match (Abraham, Dec 3, 2026): once more at the hold's end, by Sola's reference, before anything is flagged
  {
    const candidates = await db.select({ id: schema.orders.id }).from(schema.orders).where(and(inArray(schema.orders.id, orderIds), eq(schema.orders.paymentResult, CARD_APPROVED), sql`${schema.orders.paidCents} <= 0`));
    const { autoMatchOrder } = await import("@/lib/sola-automatch");
    for (const c of candidates) await autoMatchOrder(c.id, { source: "hold ending" });
  }
  const rows = await db
    .select({ id: schema.orders.id })
    .from(schema.orders)
    .where(and(inArray(schema.orders.id, orderIds), eq(schema.orders.paymentResult, CARD_APPROVED), sql`${schema.orders.paidCents} <= 0`));
  if (!rows.length) return [];
  const note = "Sola returned approved, but the sale was not found in Sola's records before the hold ended: check it in Sola, then record it with its Ref # or release the order. ";
  const flagged = await db
    .update(schema.orders)
    .set({ status: "NEEDS_ATTENTION", holdExpiresAt: null, updatedAt: new Date(), notes: sql`COALESCE(${schema.orders.notes}, '') || ${note}` })
    .where(and(inArray(schema.orders.id, rows.map((r) => r.id)), inArray(schema.orders.status, [...CARD_WAITING])))
    .returning({ id: schema.orders.id });
  const { explainStatus } = await import("@/lib/status-history");
  const { orderNumber } = await import("@/lib/order-number");
  for (const f of flagged) {
    await explainStatus(f.id, "NEEDS_ATTENTION", note.trim()).catch(() => undefined);
    await db.insert(schema.auditLog).values({ action: "payment.card_approved_not_found", entityType: "order", entityId: String(f.id), after: { note: note.trim() } });
  }
  if (flagged.length) {
    const { alertOwner } = await import("@/lib/ops-alerts");
    const list = flagged.map((f) => `#${orderNumber(f.id)}`).join(", ");
    await alertOwner(
      "a card approval was not found in Sola",
      `Sola returned approved for order ${list}, but the sale was not found in Sola's records before the hold ended. The order was not released: it is marked Needs staff attention. Please check it in Sola, then record it with its Ref # or release it.`,
      { type: "payment_callback", id: `card-approved-${flagged[0].id}` },
    ).catch(() => null);
  }
  return flagged.map((f) => f.id);
}

/**
 * Payments deep check Dec 2 item 3: one Sola transaction by its reference (Sola's reporting API, read-only,
 * "Report:Transaction" with xRefNum). Null when Sola does not know it. Throws when Sola cannot be read.
 */
export async function solaTransactionByRef(ref: string, fetcher: typeof fetch = fetch, env: Record<string, string | undefined> = process.env): Promise<{ invoice: string | null; approved: boolean; cents: number } | null> {
  const key = env.SOLA_API_KEY;
  if (!key) throw new Error("SOLA_API_KEY is not set");
  const res = await fetcher("https://x1.cardknox.com/reportjson", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ xKey: key, xVersion: "5.0.0", xSoftwareName: "Hup Up Attractions", xSoftwareVersion: "1.0", xCommand: "Report:Transaction", xRefNum: ref }),
    signal: AbortSignal.timeout(5_000),
  });
  const j = (await res.json().catch(() => ({}))) as { xResult?: string; xError?: string; xReportData?: Record<string, string>[] };
  if (j.xResult && j.xResult !== "S") {
    if (/not found|no record/i.test(j.xError ?? "")) return null;
    throw new Error(j.xError || j.xResult);
  }
  const r = (j.xReportData ?? []).find((x) => String(x.xRefNum ?? "") === ref);
  if (!r) return null;
  const status = String(r.xResponseResult ?? r.xStatus ?? "");
  return { invoice: r.xInvoice ? String(r.xInvoice) : null, approved: /^approv/i.test(status) && !/void/i.test(String(r.xStatus ?? "")), cents: Math.round(Number(r.xAmount ?? 0) * 100) };
}
