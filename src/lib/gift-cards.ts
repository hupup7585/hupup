import { desc, eq, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { db, schema } from "@/lib/db";

/**
 * Payments A98, A99 and A215 (Abraham's approved list, Dec 3, 2026): gift cards. Admin switch giftCardsOn (Payments),
 * Off by default (today: no gift cards). Owner only.
 *  - A98: issue a gift card (a code and an amount; optionally the customer and the order it was sold on, A215).
 *  - A99: look up a code: its balance and every use.
 *  - Use on an order: the card's balance goes down here and the payment is recorded on the order through the usual
 *    Record Payment (method "other", reference "Gift card CODE"); if that is refused, the card's balance is put back.
 * Records only: no card is charged, nothing is refunded, nothing is sent to anyone. Never deleted (a card is voided).
 */
type S = Record<string, unknown>;
const on = (v: unknown) => v === true || v === "true";
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
type By = { userId: number | null; name: string };

export function giftCardsOn(s: S): boolean {
  return on(s.giftCardsOn);
}

/** A readable code: 12 letters and digits in groups of four (no 0, O, 1 or I). */
export function newGiftCode(): string {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const b = randomBytes(12);
  const s = Array.from(b, (x) => A[x % A.length]).join("");
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

export const cleanCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^(.{4})(.{4})(.{4})$/, "$1-$2-$3");

/** A98/A215: issue a gift card. */
export async function issueGiftCard(input: { cents: number; customerId?: number | null; soldOnOrderId?: number | null; note?: string; /** Website W3: the Sola reference of the paid sale (one card per reference) */ solaRef?: string | null }, by: By): Promise<{ ok: boolean; message: string; code?: string }> {
  if (!Number.isInteger(input.cents) || input.cents <= 0 || input.cents > 1_000_000) return { ok: false, message: "Enter the gift card amount (more than $0, up to $10,000)." };
  if (input.soldOnOrderId) {
    const [o] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, input.soldOnOrderId)).limit(1);
    if (!o) return { ok: false, message: "The order it was sold on was not found." };
  }
  // Payments audit (Dec 4, 2026): a double click issued two cards. Under one lock, a card of the same amount, by the same
  // person, for the same customer and order in the last 15 seconds is looked for; the first click issues it.
  // Website W3 (Dec 4, 2026): a card paid through Sola is keyed on its Sola reference instead: one card per reference
  // (Sola's notice sent again, or the 3-hourly retry, gets the same card back), and two buyers of the same amount a few
  // seconds apart each get their own card.
  const solaRef = String(input.solaRef ?? "").trim().slice(0, 60) || null;
  return db.transaction(async (tx) => {
    if (solaRef) {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(771103, hashtext(${solaRef}))`);
      const had = await tx.execute(sql`SELECT g.code FROM audit_log a JOIN gift_cards g ON g.id::text = a.entity_id WHERE a.action = 'gift_card.issued' AND a.entity_type = 'gift_card' AND a.after->>'solaRef' = ${solaRef} LIMIT 1`);
      const code = (had.rows[0] as { code?: string } | undefined)?.code;
      if (code) return { ok: true, message: `Gift card ${code} was already issued for Sola reference ${solaRef}.`, code };
    }
    await tx.execute(sql`SELECT pg_advisory_xact_lock(771102, ${by.userId ?? 0})`);
    const twice = solaRef ? { rows: [] as unknown[] } : await tx.execute(sql`SELECT 1 FROM gift_cards WHERE initial_cents = ${input.cents} AND issued_by IS NOT DISTINCT FROM ${by.userId}::int AND customer_id IS NOT DISTINCT FROM ${input.customerId ?? null}::int AND sold_on_order_id IS NOT DISTINCT FROM ${input.soldOnOrderId ?? null}::int AND created_at > now() - interval '15 seconds' LIMIT 1`);
    if (twice.rows.length) return { ok: false, message: "This gift card was just issued (the button was pressed twice). To issue a second card of the same amount, wait 15 seconds and issue it again." };
    let code = newGiftCode();
    for (let i = 0; i < 5; i++) {
      const [dup] = await tx.select({ id: schema.giftCards.id }).from(schema.giftCards).where(eq(schema.giftCards.code, code)).limit(1);
      if (!dup) break;
      code = newGiftCode();
    }
    const [g] = await tx.insert(schema.giftCards).values({ code, initialCents: input.cents, balanceCents: input.cents, customerId: input.customerId ?? null, soldOnOrderId: input.soldOnOrderId ?? null, note: input.note?.trim().slice(0, 300) || null, issuedBy: by.userId }).returning();
    await tx.insert(schema.auditLog).values({ userId: by.userId, action: "gift_card.issued", entityType: "gift_card", entityId: String(g.id), after: { code, cents: input.cents, soldOnOrderId: input.soldOnOrderId ?? null, by: by.name, ...(solaRef ? { solaRef } : {}) } });
    return { ok: true, message: `Gift card ${code} issued for ${usd(input.cents)}. Nothing was charged here.`, code };
  });
}

/** A99: a card and its uses (newest first), or null. */
export async function lookupGiftCard(code: string) {
  const [g] = await db.select().from(schema.giftCards).where(eq(schema.giftCards.code, cleanCode(code))).limit(1);
  if (!g) return null;
  const uses = await db.select().from(schema.giftCardUses).where(eq(schema.giftCardUses.giftCardId, g.id)).orderBy(desc(schema.giftCardUses.id));
  return { card: g, uses };
}

export async function listGiftCards(limit = 50) {
  return db.select().from(schema.giftCards).orderBy(desc(schema.giftCards.id)).limit(limit);
}

/**
 * Takes `cents` off the card for an order (locked, never below zero). Returns the use id so it can be put back when
 * the order's payment is refused. The caller records the payment on the order.
 */
export async function takeFromGiftCard(code: string, orderId: number, cents: number, by: By): Promise<{ ok: true; useId: number; left: number; code: string } | { ok: false; message: string }> {
  if (!Number.isInteger(cents) || cents <= 0) return { ok: false, message: "Enter the amount to use (more than $0)." };
  const c = cleanCode(code);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM gift_cards WHERE code = ${c} FOR UPDATE`);
    const [g] = await tx.select().from(schema.giftCards).where(eq(schema.giftCards.code, c)).limit(1);
    if (!g) return { ok: false as const, message: "No gift card has this code." };
    if (g.status !== "active") return { ok: false as const, message: "This gift card is voided." };
    if (cents > g.balanceCents) return { ok: false as const, message: `This gift card has ${usd(g.balanceCents)} left.` };
    const [o] = await tx.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
    if (!o) return { ok: false as const, message: "Order not found." };
    await tx.update(schema.giftCards).set({ balanceCents: g.balanceCents - cents }).where(eq(schema.giftCards.id, g.id));
    const [u] = await tx.insert(schema.giftCardUses).values({ giftCardId: g.id, orderId, cents, note: "Used on the order", byUser: by.userId }).returning();
    await tx.insert(schema.auditLog).values({ userId: by.userId, action: "gift_card.used", entityType: "gift_card", entityId: String(g.id), after: { code: c, orderId, cents, left: g.balanceCents - cents, by: by.name } });
    return { ok: true as const, useId: u.id, left: g.balanceCents - cents, code: c };
  });
}

/**
 * Puts a use back (the order's payment was refused): a line with the opposite amount, never a delete.
 * Payments audit (Dec 4, 2026): a use is put back once only (a second call, e.g. a retry, changes nothing; the put-back
 * line names its use), and the put-back is in the Activity log like every other gift card change.
 */
export const putBackNote = (useId: number, why: string) => `Put back (use ${useId}): ${why.slice(0, 200)}`;
export async function putBackGiftCardUse(useId: number, why: string, by: By): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [u] = await tx.select().from(schema.giftCardUses).where(eq(schema.giftCardUses.id, useId)).limit(1);
    if (!u || u.cents <= 0) return false;
    await tx.execute(sql`SELECT id FROM gift_cards WHERE id = ${u.giftCardId} FOR UPDATE`);
    const done = await tx.execute(sql`SELECT 1 FROM gift_card_uses WHERE gift_card_id = ${u.giftCardId} AND note LIKE ${`Put back (use ${useId}):%`} LIMIT 1`);
    if (done.rows.length) return false;
    await tx.execute(sql`UPDATE gift_cards SET balance_cents = balance_cents + ${u.cents} WHERE id = ${u.giftCardId}`);
    await tx.insert(schema.giftCardUses).values({ giftCardId: u.giftCardId, orderId: u.orderId, cents: -u.cents, note: putBackNote(useId, why), byUser: by.userId });
    await tx.insert(schema.auditLog).values({ userId: by.userId, action: "gift_card.put_back", entityType: "gift_card", entityId: String(u.giftCardId), after: { useId, orderId: u.orderId, cents: u.cents, why: why.slice(0, 200), by: by.name } });
    return true;
  });
}

/** Voids a card (Owner): its balance can no longer be used. Never deleted. */
export async function voidGiftCard(code: string, reason: string, by: By): Promise<{ ok: boolean; message: string }> {
  const why = reason.trim().slice(0, 300);
  if (!why) return { ok: false, message: "Say why the gift card is voided." };
  // Payments audit (Dec 4, 2026): under the card's lock, like a use, so a use at the same moment is never missed in
  // the balance the log and the message show
  return db.transaction(async (tx) => {
    const c = cleanCode(code);
    await tx.execute(sql`SELECT id FROM gift_cards WHERE code = ${c} FOR UPDATE`);
    const [g] = await tx.select().from(schema.giftCards).where(eq(schema.giftCards.code, c)).limit(1);
    if (!g) return { ok: false, message: "No gift card has this code." };
    if (g.status !== "active") return { ok: false, message: "This gift card is already voided." };
    await tx.update(schema.giftCards).set({ status: "voided", note: `${g.note ? `${g.note} | ` : ""}Voided: ${why}` }).where(eq(schema.giftCards.id, g.id));
    await tx.insert(schema.auditLog).values({ userId: by.userId, action: "gift_card.voided", entityType: "gift_card", entityId: String(g.id), after: { code: g.code, balanceCents: g.balanceCents, reason: why, by: by.name } });
    return { ok: true, message: `Gift card ${g.code} voided (${usd(g.balanceCents)} was left). Nothing was refunded.` };
  });
}
