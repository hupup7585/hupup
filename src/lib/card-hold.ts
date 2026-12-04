import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { cleanWords } from "@/lib/draft-words";
import { orderIdFromNumber, orderNumber } from "@/lib/order-number";

/**
 * Abraham's ideas list (Dec 4, 2026), Payments #4: a damage deposit held on the customer's card (an authorization that
 * moves no money) and released after pickup. Admin switch cardHoldOn (Payments), Off by default = today (no card holds;
 * the security deposit stays a record staff keep by hand, A58).
 *
 *  - Staff make a card hold link on the order page (the security deposit's suggested amount, or one staff type). It is
 *    Sola's own card page with "authorization only" (cc:authonly) and its own invoice (HU-1234-H), so it is never read
 *    as a payment (the order's own invoice is HU-1234).
 *  - Sola's notice for an approved hold records it as the order's security deposit, held "by card hold" with Sola's Ref #.
 *  - Release (cc:voidrelease: the hold drops off the card, nothing charged), by the Owner's rule (cardHoldRelease):
 *    "pickup" (the default): once the order is picked up (the daily check); "days": the Owner's number of days after the
 *    event; "ownerClick": only when the Owner clicks Release. The Owner can always release by hand.
 *  - Keep part or all for damage (cc:capture of the exact amount, never more than held): the Owner only, with a reason.
 *
 * Open question for Abraham: does his Sola Payment Site allow "authorization only" (and what Sola charges for each
 * authorization)? Until he says, the switch stays Off. Cost: Sola's usual per-transaction fee on each hold and release;
 * a kept amount pays Sola's usual card fee. Card companies drop an uncaptured hold by themselves after about 7 days.
 */
type S = Record<string, unknown>;
type Fetch = typeof fetch;
const on = (v: unknown) => v === true || v === "true";
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
const GATEWAY = "https://x1.cardknox.com/gatewayjson";

export const HOLD_WAY = "cardHold";
export const RELEASE_RULES = ["pickup", "days", "ownerClick"] as const;
export type ReleaseRule = (typeof RELEASE_RULES)[number];

export function cardHoldOn(s: S): boolean {
  return on(s.cardHoldOn);
}

export function cardHoldRule(s: S): { release: ReleaseRule; days: number } {
  const r = String(s.cardHoldRelease ?? "pickup") as ReleaseRule;
  const t = String(s.cardHoldReleaseDays ?? "").trim();
  const days = /^\d{1,2}$/.test(t) && Number(t) >= 1 && Number(t) <= 30 ? Number(t) : 3;
  return { release: RELEASE_RULES.includes(r) ? r : "pickup", days };
}

/** The hold's own invoice (never the order's HU-1234, so a hold is never read as a payment). */
export function holdInvoice(orderId: number): string {
  return `HU-${orderNumber(orderId)}-H`;
}

export function orderIdFromHoldInvoice(invoice: string | null | undefined): number | null {
  const m = /^HU-(\d{1,9})-H$/i.exec(String(invoice ?? "").trim());
  if (!m) return null;
  const id = orderIdFromNumber(Number(m[1]));
  return id > 0 ? id : null;
}

/**
 * Sola's card page for the hold (authorization only), or a reason it cannot be made. The page's description is the
 * approved words only (cardHoldWords; empty = none, nothing new shown to the customer).
 */
export async function cardHoldLink(s: S, orderId: number, cents: number): Promise<{ url: string } | { error: string }> {
  if (!cardHoldOn(s)) return { error: "Card holds are switched off (All Settings, Payments)." };
  if (!Number.isInteger(cents) || cents <= 0 || cents > 10_000_000) return { error: "Enter the hold amount (more than $0)." };
  const pm = await import("@/lib/preview-money");
  if (await pm.previewBlocksMoney()) return { error: pm.PREVIEW_MONEY_MESSAGE };
  const site = process.env.SOLA_PAYMENTSITE_NAME;
  if (!site) return { error: "Not active yet: SOLA_PAYMENTSITE_NAME isn't in Vercel." };
  const held = await db.select({ id: schema.securityDeposits.id }).from(schema.securityDeposits).where(and(eq(schema.securityDeposits.orderId, orderId), eq(schema.securityDeposits.status, "held")));
  if (held.length) return { error: "A security deposit is already held on this order. Release or keep it first." };
  const [o] = await db.select({ id: schema.orders.id, customerId: schema.orders.customerId }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { error: "Order not found." };
  const p = new URLSearchParams({ xCommand: "cc:authonly", xAmount: (cents / 100).toFixed(2), xInvoice: holdInvoice(orderId) });
  const words = cleanWords(s.cardHoldWords);
  if (words) p.set("xDescription", words);
  await db.insert(schema.auditLog).values({ action: "order.card_hold_link", entityType: "order", entityId: String(orderId), after: { cents } });
  return { url: `https://secure.cardknox.com/${encodeURIComponent(site)}?${p.toString()}` };
}

/**
 * Sola's notice for a hold (cc:authonly on a hold invoice): an approved one is recorded as the order's security deposit,
 * held by card hold with Sola's Ref #, once. Returns null when the notice is not a hold (the usual handling goes on).
 */
export async function recordHoldNotice(fields: { command: string; invoice: string | undefined; ref: string | undefined; amount: string | undefined; approved: boolean; last4: string | null }): Promise<string | null> {
  if (!/^cc:authonly$/i.test(fields.command.trim())) return null;
  const orderId = orderIdFromHoldInvoice(fields.invoice);
  if (!orderId) return null;
  if (!fields.approved) return "hold declined";
  const ref = String(fields.ref ?? "").trim();
  const cents = Math.round(Number(fields.amount ?? "0") * 100);
  if (!ref || !Number.isInteger(cents) || cents <= 0) return "hold without ref or amount";
  return db.transaction(async (tx) => {
    const o = (await tx.execute(sql`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`)).rows[0];
    if (!o) return "hold for an unknown order";
    const same = await tx.execute(sql`SELECT 1 FROM audit_log WHERE action = 'order.card_hold_taken' AND entity_id = ${String(orderId)} AND after->>'ref' = ${ref} LIMIT 1`);
    if (same.rows.length) return "hold already recorded";
    const [row] = await tx.insert(schema.securityDeposits).values({ orderId, amountCents: cents, method: HOLD_WAY, note: `Card hold, Sola Ref # ${ref}${fields.last4 ? `, card ending ${fields.last4}` : ""}` }).returning();
    await tx.insert(schema.auditLog).values({ action: "order.card_hold_taken", entityType: "order", entityId: String(orderId), after: { id: row.id, ref, cents } });
    return "hold recorded";
  });
}

function refOf(note: string | null): string | null {
  return /Sola Ref # (\w+)/.exec(note ?? "")?.[1] ?? null;
}

async function gateway(body: Record<string, string>, fetcher: Fetch): Promise<{ ok: true; ref: string | null } | { ok: false; message: string; unknown?: boolean }> {
  const pm = await import("@/lib/preview-money");
  if (await pm.previewBlocksMoney()) return { ok: false, message: pm.PREVIEW_MONEY_MESSAGE };
  const key = process.env.SOLA_API_KEY;
  if (!key) return { ok: false, message: "Not active yet: SOLA_API_KEY isn't in Vercel." };
  let res: Response;
  try {
    res = await fetcher(GATEWAY, { method: "POST", signal: AbortSignal.timeout(25_000), headers: { "Content-Type": "application/json" }, body: JSON.stringify({ xKey: key, xVersion: "5.0.0", xSoftwareName: "Hup Up Attractions", xSoftwareVersion: "1.0", ...body }) });
  } catch (e) {
    return { ok: false, unknown: true, message: `No answer from Sola (${e instanceof Error ? e.message : String(e)}). Check the hold in Sola before trying again.` };
  }
  const j = (await res.json().catch(() => ({}))) as { xResult?: string; xError?: string; xStatus?: string; xRefNum?: string };
  return j.xResult === "A" ? { ok: true, ref: j.xRefNum ?? null } : { ok: false, message: `Sola says: ${j.xError || j.xStatus || `answered ${res.status}`}` };
}

type By = { userId: number | null; name: string; role?: string };

/** Releases a held card hold (nothing charged). The Owner, or the daily check by the Owner's rule. */
export async function releaseCardHold(s: S, depositId: number, by: By, why: string, fetcher: Fetch = fetch): Promise<{ ok: boolean; message: string }> {
  if (!cardHoldOn(s)) return { ok: false, message: "Card holds are switched off (All Settings, Payments)." };
  const [d] = await db.select().from(schema.securityDeposits).where(eq(schema.securityDeposits.id, depositId));
  if (!d || d.method !== HOLD_WAY) return { ok: false, message: "Card hold not found." };
  if (d.status !== "held") return { ok: false, message: "This card hold was already released or kept." };
  const ref = refOf(d.note);
  if (!ref) return { ok: false, message: "This card hold has no Sola Ref #." };
  const r = await gateway({ xCommand: "cc:voidrelease", xRefNum: ref }, fetcher);
  if (!r.ok) return r;
  const { decideSecurityDeposit } = await import("@/lib/security-deposits");
  await decideSecurityDeposit(depositId, 0, "", by);
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "order.card_hold_released", entityType: "order", entityId: String(d.orderId), after: { id: depositId, ref, why } });
  return { ok: true, message: `Card hold of ${usd(d.amountCents)} released in Sola. Nothing was charged.` };
}

/** Keeps part or all of a card hold for damage: Sola captures exactly that amount (the Owner only, with a reason). */
export async function keepFromCardHold(s: S, depositId: number, cents: number, reason: string, by: By, fetcher: Fetch = fetch): Promise<{ ok: boolean; message: string }> {
  if (!cardHoldOn(s)) return { ok: false, message: "Card holds are switched off (All Settings, Payments)." };
  if (by.role !== "owner") return { ok: false, message: "Only the Owner can keep money from a card hold." };
  const why = reason.trim().slice(0, 300);
  if (!why) return { ok: false, message: "Say why part or all of the hold is kept." };
  const [d] = await db.select().from(schema.securityDeposits).where(eq(schema.securityDeposits.id, depositId));
  if (!d || d.method !== HOLD_WAY) return { ok: false, message: "Card hold not found." };
  if (d.status !== "held") return { ok: false, message: "This card hold was already released or kept." };
  if (!Number.isInteger(cents) || cents <= 0 || cents > d.amountCents) return { ok: false, message: `Keep between $0.01 and ${usd(d.amountCents)}.` };
  const ref = refOf(d.note);
  if (!ref) return { ok: false, message: "This card hold has no Sola Ref #." };
  // once: claimed before Sola is asked, so a double click never captures twice
  const claim = await db.execute(sql`UPDATE security_deposits SET status = 'kept', kept_cents = ${cents}, decided_by = ${by.userId}, decided_at = now(), note = COALESCE(note, '') || ${` | Keeping ${usd(cents)}: ${why}`} WHERE id = ${depositId} AND status = 'held' RETURNING id`);
  if (!claim.rows.length) return { ok: false, message: "This card hold was already released or kept." };
  const r = await gateway({ xCommand: "cc:capture", xRefNum: ref, xAmount: (cents / 100).toFixed(2) }, fetcher);
  if (!r.ok && r.unknown) {
    // no answer: the capture may have gone through, so it stays marked kept (never captured twice); staff check Sola
    await db.execute(sql`UPDATE security_deposits SET note = COALESCE(note, '') || ${` | Sola did not answer; check Sola for this capture`} WHERE id = ${depositId}`);
    await db.insert(schema.auditLog).values({ userId: by.userId, action: "order.card_hold_keep_unknown", entityType: "order", entityId: String(d.orderId), after: { id: depositId, ref, cents } });
    return { ok: false, message: `${r.message} It stays marked kept so it is never taken twice; if Sola shows no capture, release the hold in Sola.` };
  }
  if (!r.ok) {
    await db.execute(sql`UPDATE security_deposits SET status = 'held', kept_cents = 0, decided_by = NULL, decided_at = NULL, note = COALESCE(note, '') || ${` | Not kept: ${r.message}`} WHERE id = ${depositId}`);
    return r;
  }
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "order.card_hold_kept", entityType: "order", entityId: String(d.orderId), after: { id: depositId, ref, captureRef: r.ref, cents, releasedCents: d.amountCents - cents, reason: why, by: by.name } });
  return { ok: true, message: `Kept ${usd(cents)} from the card hold (Sola Ref # ${r.ref ?? ref}); the rest, ${usd(d.amountCents - cents)}, drops off the card.` };
}

/** The card holds due for release by the Owner's rule (none for "ownerClick"). */
export async function holdsDueForRelease(s: S, now: Date = new Date()): Promise<{ id: number; orderId: number }[]> {
  if (!cardHoldOn(s)) return [];
  const r = cardHoldRule(s);
  if (r.release === "ownerClick") return [];
  const rows =
    r.release === "pickup"
      ? await db.execute(sql`SELECT sd.id, sd.order_id FROM security_deposits sd JOIN orders o ON o.id = sd.order_id WHERE sd.method = ${HOLD_WAY} AND sd.status = 'held' AND (o.status = 'PICKED_UP' OR EXISTS (SELECT 1 FROM delivery_events e WHERE e.order_id = sd.order_id AND e.stage = 'picked_up'))`)
      : await db.execute(sql`SELECT sd.id, sd.order_id FROM security_deposits sd JOIN orders o ON o.id = sd.order_id WHERE sd.method = ${HOLD_WAY} AND sd.status = 'held' AND COALESCE(o.pickup_date, o.event_date)::date + ${r.days}::int <= ${now.toISOString().slice(0, 10)}::date`);
  return (rows.rows as { id: number; order_id: number }[]).map((x) => ({ id: Number(x.id), orderId: Number(x.order_id) }));
}

/** The daily check: releases the holds due by the Owner's rule. */
export async function releaseDueHolds(s: S, now: Date = new Date(), fetcher: Fetch = fetch): Promise<{ released: number[]; failed: { id: number; message: string }[] }> {
  const out = { released: [] as number[], failed: [] as { id: number; message: string }[] };
  for (const h of await holdsDueForRelease(s, now)) {
    const r = await releaseCardHold(s, h.id, { userId: null, name: "Daily check" }, cardHoldRule(s).release, fetcher);
    if (r.ok) out.released.push(h.id);
    else out.failed.push({ id: h.id, message: r.message });
  }
  return out;
}
