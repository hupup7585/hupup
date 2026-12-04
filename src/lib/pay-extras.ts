import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { cleanWords } from "@/lib/draft-words";

/**
 * Abraham's ideas list (Dec 4, 2026, approved), Payments #3 and #8. Every switch is Off by default = today. New words a
 * customer reads stay drafts until Abraham approves them (an empty approved copy = nothing new is shown).
 *
 * #3 Split payment (two or more cards for one order) on the payment link (payLinkSplitOn):
 *  - the customer types the amount for this card; the server checks it (never more than is due, at least the minimum,
 *    and what is left is either nothing or at least the minimum), up to the Owner's number of cards;
 *  - the first card's payment keeps the order waiting for the rest (Awaiting payment, balance due, never Needs
 *    attention), like a partial amount staff chose with Charge Card Now, and the items stay held for the Owner's minutes
 *    so the next card can be used; the last card always pays what is left;
 *  - one-day orders only (several days paid together go as one payment, as today); not with a deposit or a payment plan
 *    part (then the link takes that amount, as today).
 *  Staff already split a payment on the Admin order page (A92, splitPaymentOn) and charge part of a balance with Charge
 *  Card Now (a planned partial amount): reused, not rebuilt.
 *
 * #8 Tip at checkout (payTipOn): the customer may choose a tip on the payment link before paying: the Owner's choices
 *  (percent of the rentals or of the order, or dollar amounts), an optional own amount up to the Owner's maximum, never
 *  preselected. The tip is added to the order as the approved tip line (A109's line: amount only, no sales tax), so the
 *  total, the receipt, the invoice and the books include it, and the card page asks for the total with the tip.
 *  The tips report (Payments, More Payment Tools) lists each checkout tip with the order's delivery and pickup staff, and
 *  what each one gets by the Owner's rule (payTipGoesTo).
 *
 * Nothing here charges, refunds or voids a card by itself: the customer pays on Sola's own card page, as today.
 */
type S = Record<string, unknown>;
const on = (v: unknown) => v === true || v === "true";
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
const int = (v: unknown, lo: number, hi: number, dflt: number) => {
  const t = String(v ?? "").trim();
  const n = Number(t);
  return /^\d{1,6}$/.test(t) && n >= lo && n <= hi ? n : dflt;
};
const dollarsToCents = (v: unknown, dflt: number) => {
  const t = String(v ?? "").trim().replace(/^\$/, "");
  return /^\d{1,6}(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : dflt;
};

// ---------- #3 split payment ----------

export const SPLIT_ACTION = "order.customer_split_started";

/** The Owner's split rules: how many cards (2 to 4), the smallest amount per card, minutes the items stay held between cards. */
export function splitRule(s: S): { maxCards: number; minCents: number; holdMinutes: number } {
  return { maxCards: int(s.payLinkSplitMaxCards, 2, 4, 2), minCents: dollarsToCents(s.payLinkSplitMinDollars, 1000), holdMinutes: int(s.payLinkSplitHoldMinutes, 1, 60, 15) };
}

/** The approved box words, or "" (nothing shown). Needs the switch On. */
export function splitWords(s: S): string {
  return on(s.payLinkSplitOn) ? cleanWords(s.payLinkSplitWords) : "";
}

/**
 * How many cards already paid a part by the split box (the last 24 hours, the link's life). A card page opened and left
 * without paying does not count: each part notes what was paid before it, and only parts after which more was paid count.
 */
export async function splitPartsSoFar(orderId: number, paidNowCents: number): Promise<number> {
  const r = await db.execute(sql`SELECT count(DISTINCT (after->>'paidBefore')::int)::int AS n FROM audit_log WHERE action = ${SPLIT_ACTION} AND entity_type = 'order' AND entity_id = ${String(orderId)} AND created_at > now() - interval '24 hours' AND (after->>'paidBefore')::int < ${paidNowCents}::int`);
  return Number((r.rows[0] as { n?: number } | undefined)?.n ?? 0);
}

/**
 * Checks the amount for this card. null = the amount is fine (or equals what is due: an ordinary full payment).
 * Otherwise the customer-facing reason, in the approved words' place (these lines are drafts in the report too).
 */
export function checkSplitAmount(s: S, dueCents: number, cents: number, partsSoFar: number): string | null {
  const r = splitRule(s);
  if (!Number.isInteger(cents) || cents <= 0) return "Please enter the amount for this card.";
  if (cents > dueCents) return `Please enter no more than ${usd(dueCents)}.`;
  if (cents === dueCents) return null;
  if (partsSoFar >= r.maxCards - 1) return `Please pay the rest, ${usd(dueCents)}, with this card.`;
  if (cents < r.minCents) return `Please enter at least ${usd(r.minCents)} for this card.`;
  if (dueCents - cents < r.minCents) return `Please leave at least ${usd(r.minCents)} for the next card, or pay the whole ${usd(dueCents)}.`;
  return null;
}

/** What the split box offers on this order now, or null (no box: switch Off, words not approved, several days, deposit). */
export async function splitOffer(s: S, orderIds: number[], dueCents: number, linkTakesWholeDue: boolean, paidNowCents: number): Promise<{ label: string; minCents: number; dueCents: number; lastCard: boolean } | null> {
  const label = splitWords(s);
  if (!label || orderIds.length !== 1 || !linkTakesWholeDue || dueCents <= 0) return null;
  const r = splitRule(s);
  const parts = await splitPartsSoFar(orderIds[0], paidNowCents);
  if (dueCents < r.minCents * 2 && parts === 0) return null; // too small to split
  return { label, minCents: r.minCents, dueCents, lastCard: parts >= r.maxCards - 1 };
}

/** Records this card's planned part (read by the payment: the order keeps waiting for the rest, no Needs attention). */
export async function startSplitPart(orderId: number, cents: number, dueCents: number, paidBeforeCents: number): Promise<void> {
  await db.insert(schema.auditLog).values({ action: SPLIT_ACTION, entityType: "order", entityId: String(orderId), after: { cents, due: dueCents, partial: cents < dueCents, paidBefore: paidBeforeCents } });
}

/** True when this payment is a customer's planned split part (the order keeps waiting for the rest). */
export async function isCustomerSplitPart(orderId: number, cents: number): Promise<boolean> {
  const r = await db.execute(sql`SELECT 1 FROM audit_log WHERE action = ${SPLIT_ACTION} AND entity_type = 'order' AND entity_id = ${String(orderId)} AND (after->>'cents')::int = ${cents} AND (after->>'partial') = 'true' AND created_at > now() - interval '24 hours' LIMIT 1`);
  return r.rows.length > 0;
}

// ---------- #8 tip at checkout ----------

export type TipChoice = { label: string; cents: number };

/** The approved tip heading and the approved tip line name (both needed), or null: no tip box. */
export function tipWords(s: S): { heading: string; lineName: string } | null {
  if (!on(s.payTipOn)) return null;
  const heading = cleanWords(s.payTipHeading);
  const lineName = cleanWords(s.tipLineName).replace(/\s+/g, " ").slice(0, 60);
  return heading && lineName ? { heading, lineName } : null;
}

export function tipRule(s: S): { mode: "percent" | "dollars"; base: "rentals" | "total"; choices: number[]; customOn: boolean; maxCents: number; goesTo: "deliveryStaff" | "bothStaff" | "business" } {
  const mode = s.payTipMode === "dollars" ? "dollars" : "percent";
  const choices = String(s.payTipChoices ?? "")
    .split(/[\s,;]+/)
    .map((x) => x.trim().replace(/^\$|%$/g, ""))
    .filter((x) => /^\d{1,4}(\.\d{1,2})?$/.test(x))
    .map(Number)
    .filter((n) => n > 0 && (mode === "dollars" || n <= 100))
    .slice(0, 5);
  return {
    mode,
    base: s.payTipBase === "total" ? "total" : "rentals",
    choices: choices.length ? [...new Set(choices)] : mode === "percent" ? [10, 15, 20] : [10, 20, 30],
    customOn: on(s.payTipCustomOn),
    maxCents: dollarsToCents(s.payTipMaxDollars, 20000) || 20000,
    goesTo: s.payTipGoesTo === "business" ? "business" : s.payTipGoesTo === "bothStaff" ? "bothStaff" : "deliveryStaff",
  };
}

/** The tip choices for this order, worked out on the server (the page only sends which one, or an own amount). */
export function tipChoices(s: S, order: { subtotalCents: number; totalCents: number | null }): TipChoice[] {
  const r = tipRule(s);
  const base = r.base === "total" ? (order.totalCents ?? order.subtotalCents) : order.subtotalCents;
  return r.choices
    .map((n) => (r.mode === "percent" ? { label: `${n}%`, cents: Math.round((base * n) / 100) } : { label: usd(Math.round(n * 100)), cents: Math.round(n * 100) }))
    .filter((c) => c.cents > 0 && c.cents <= r.maxCents);
}

/** The tip box for this order, or null (switch Off, words not approved, or the order already has its tip line). */
export async function tipOffer(s: S, orderId: number): Promise<{ heading: string; choices: TipChoice[]; customOn: boolean; maxCents: number } | null> {
  const w = tipWords(s);
  if (!w) return null;
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return null;
  if (!(await tipLineFree(orderId, w.lineName))) return null;
  const r = tipRule(s);
  const choices = tipChoices(s, await tipBase(s, o));
  if (!choices.length && !r.customOn) return null;
  return { heading: w.heading, choices, customOn: r.customOn, maxCents: r.maxCents };
}

async function tipLine(orderId: number, name: string): Promise<{ id: number; amountCents: number; lockedAt: Date | null } | undefined> {
  const [row] = await db.select({ id: schema.orderServices.id, amountCents: schema.orderServices.amountCents, lockedAt: schema.orderServices.lockedAt }).from(schema.orderServices).where(and(eq(schema.orderServices.orderId, orderId), eq(schema.orderServices.name, name))).limit(1);
  return row;
}

/**
 * The order the tip is worked out on: without the box's own unpaid tip line (a customer who comes back chooses again on
 * the order as it was, so a percent of the order total never includes the earlier tip).
 */
export async function tipBase<T extends { id: number; subtotalCents: number; totalCents: number | null }>(s: S, o: T): Promise<T> {
  const w = tipWords(s);
  if (!w || o.totalCents == null) return o;
  const line = await tipLine(o.id, w.lineName);
  return line && !line.lockedAt ? { ...o, totalCents: o.totalCents - line.amountCents } : o;
}

/** True when the line was put there by the tip box (not by staff with Add Service). */
async function fromCheckout(orderId: number, serviceId: number): Promise<boolean> {
  const r = await db.execute(sql`SELECT 1 FROM audit_log WHERE action = 'order.checkout_tip' AND entity_type = 'order' AND entity_id = ${String(orderId)} AND (after->>'serviceId')::int = ${serviceId}::int LIMIT 1`);
  return r.rows.length > 0;
}

/**
 * The tip box may (re)set the tip: no tip line yet, or the box's own line that is not paid for yet (a customer who left
 * the card page and came back chooses again; staff's own tip line and a paid one are never touched).
 */
export async function tipLineFree(orderId: number, name: string): Promise<boolean> {
  const line = await tipLine(orderId, name);
  return !line || (!line.lockedAt && (await fromCheckout(orderId, line.id)));
}

/**
 * The tip the customer chose: a choice index, or an own amount in cents. Checked on the server; null = no tip.
 * Returns an error line for a wrong own amount.
 */
export function chosenTipCents(s: S, order: { subtotalCents: number; totalCents: number | null }, pick: { index?: number | null; cents?: number | null } | null | undefined): { cents: number } | { error: string } | null {
  if (!pick) return null;
  const r = tipRule(s);
  if (pick.index !== undefined && pick.index !== null) {
    const c = tipChoices(s, order)[pick.index];
    return c ? { cents: c.cents } : null;
  }
  if (pick.cents !== undefined && pick.cents !== null) {
    if (!r.customOn) return null;
    if (!Number.isInteger(pick.cents) || pick.cents < 0) return { error: "Please enter the tip in dollars and cents." };
    if (pick.cents === 0) return null;
    if (pick.cents > r.maxCents) return { error: `Please enter a tip of no more than ${usd(r.maxCents)}.` };
    return { cents: pick.cents };
  }
  return null;
}

/**
 * Sets the order's checkout tip to what the customer chose (0 = no tip): adds the approved tip line (amount only, no
 * tax), or changes or removes the box's own unpaid line. Logged. Never charges. True when the order changed.
 */
export async function setCheckoutTip(s: S, orderId: number, cents: number): Promise<boolean> {
  const w = tipWords(s);
  if (!w || !Number.isInteger(cents) || cents < 0) return false;
  const line = await tipLine(orderId, w.lineName);
  if (line && (line.lockedAt || !(await fromCheckout(orderId, line.id)))) return false;
  const OS = await import("@/lib/order-services");
  const log = (serviceId: number | null) => db.insert(schema.auditLog).values({ action: "order.checkout_tip", entityType: "order", entityId: String(orderId), after: { cents, goesTo: tipRule(s).goesTo, serviceId } });
  if (line) {
    if (line.amountCents === cents) return false;
    if (cents === 0) await OS.removeService(orderId, line.id, null);
    else await OS.updateService(orderId, line.id, { name: w.lineName, amount: (cents / 100).toFixed(2), taxable: false }, null);
    await log(line.id);
    return true;
  }
  if (cents === 0) return false;
  const row = await OS.addService(orderId, { name: w.lineName, amount: (cents / 100).toFixed(2), taxable: false }, null);
  await log(row.id);
  return true;
}

/** The tips report: each checkout tip since a day, with the staff it goes to by the Owner's rule. */
export async function checkoutTips(s: S, sinceDay: string): Promise<{ orderId: number; cents: number; at: Date; staff: { id: number; name: string; cents: number }[] }[]> {
  const rows = await db
    .select({ orderId: schema.auditLog.entityId, after: schema.auditLog.after, at: schema.auditLog.createdAt })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "order.checkout_tip"), gte(schema.auditLog.createdAt, new Date(`${sinceDay}T00:00:00Z`))));
  // the last choice per order counts (a customer may choose again before paying); only paid orders, never a tip of 0
  const last = new Map<string | null, (typeof rows)[number]>();
  for (const r of [...rows].sort((a, b) => +a.at - +b.at)) last.set(r.orderId, r);
  rows.length = 0;
  rows.push(...[...last.values()].filter((r) => Number((r.after as { cents?: number } | null)?.cents ?? 0) > 0));
  if (!rows.length) return [];
  const ids = rows.map((r) => Number(r.orderId)).filter(Boolean);
  const orders = (await db.select({ id: schema.orders.id, d: schema.orders.deliveryDriverId, p: schema.orders.pickupDriverId, paid: schema.orders.paidCents }).from(schema.orders).where(inArray(schema.orders.id, ids))).filter((o) => o.paid > 0);
  const paidIds = new Set(orders.map((o) => o.id));
  for (let i = rows.length - 1; i >= 0; i--) if (!paidIds.has(Number(rows[i].orderId))) rows.splice(i, 1);
  if (!rows.length) return [];
  const staffIds = [...new Set(orders.flatMap((o) => [o.d, o.p]).filter((x): x is number => typeof x === "number"))];
  const staff = staffIds.length ? await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers).where(inArray(schema.adminUsers.id, staffIds)) : [];
  const nameOf = new Map(staff.map((x) => [x.id, x.name]));
  const goesTo = tipRule(s).goesTo;
  return rows.map((r) => {
    const cents = Number((r.after as { cents?: number } | null)?.cents ?? 0);
    const o = orders.find((x) => x.id === Number(r.orderId));
    const who = goesTo === "business" || !o ? [] : goesTo === "bothStaff" ? [...new Set([o.d, o.p].filter((x): x is number => typeof x === "number"))] : typeof o.d === "number" ? [o.d] : [];
    // split evenly; the leftover cent goes to the first person
    const each = who.length ? Math.floor(cents / who.length) : 0;
    return { orderId: Number(r.orderId), cents, at: r.at, staff: who.map((id, i) => ({ id, name: nameOf.get(id) ?? `Staff ${id}`, cents: each + (i === 0 ? cents - each * who.length : 0) })) };
  });
}
