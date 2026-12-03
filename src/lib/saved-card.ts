import { eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BUSINESS_NAME } from "@/lib/config";
import { decryptValue, encryptValue } from "@/lib/api-keys";

/**
 * Q23 (Hark for Abraham, Dec 1, 2026, 11:46 PM ET): "Charge saved card for Edit Order additions", built and OFF by
 * default, Owner only (Admin > Settings > Payments > Saved Card Charges). Until it is On, items added in Edit Order get a
 * NEW payment link for the added amount only (the existing link flow) and no saved card is ever charged.
 *
 * When On, three things are needed, and all three are checked here:
 *  1. Agreement words on the pay page (a box the customer ticks to save the card). They are NOT live: Abraham approves
 *     them first (SAVED_CARD_WORDS_APPROVED, proposed text in SAVED_CARD_AGREE_PROPOSED). The switch can't be turned on
 *     before that.
 *  2. Sola card saving: with the box ticked, Sola's card token (xToken, from Sola's approved notice) is kept encrypted
 *     for that booking (never the card number; only the last 4 are shown).
 *  3. The Owner's OK on each charge: the Owner sees the exact amount and presses Confirm; the server charges only if
 *     that amount is still exactly the balance due.
 */
export const SAVED_CARD_KEY = "saved_card_charge";
/** Abraham has not approved the agreement words yet: the box is never shown and the switch can't be turned on. */
export const SAVED_CARD_WORDS_APPROVED = false;
let approvedForTest = false;
/** Tests only (never on the live site): act as if the words were approved, to test the On path. */
export function _approveWordsForTest(on: boolean) {
  if (process.env.VITEST) approvedForTest = on;
}
const wordsApproved = () => SAVED_CARD_WORDS_APPROVED || approvedForTest;
/** Proposed words for the box on the pay page (for Abraham's approval; not live). */
export const SAVED_CARD_AGREE_PROPOSED =
  "Save my card securely with our card processor. If items are added to this booking later at my request, Hup Up Attractions may charge this card for the added items only, for the amount shown to me.";

export async function savedCardOn(): Promise<boolean> {
  const [r] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, SAVED_CARD_KEY)).limit(1);
  return wordsApproved() && (r?.value as { on?: boolean } | null)?.on === true;
}

/**
 * Card statuses Q3 (open question for Abraham, Dec 2, 2026): when On, a saved-card charge Sola approves waits as Card
 * Approved until it is found in Sola's records, like every other Sola card payment. Off (the default): counted at once,
 * as before.
 */
export async function savedCardWaitsForSola(): Promise<boolean> {
  const [r] = await db.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, "savedCardWaitsForSola")).limit(1);
  return r?.value === true || r?.value === "true";
}

/** Saved setting as stored (the switch can only be On once the words are approved). */
export async function savedCardSetting(): Promise<{ on: boolean; wordsApproved: boolean; solaReady: boolean }> {
  const [r] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, SAVED_CARD_KEY)).limit(1);
  return { on: (r?.value as { on?: boolean } | null)?.on === true && wordsApproved(), wordsApproved: wordsApproved(), solaReady: Boolean(process.env.SOLA_API_KEY) };
}

export async function setSavedCardOn(on: boolean, userId: number | null, approved = wordsApproved()): Promise<{ ok: true } | { error: string }> {
  if (on && !approved) return { error: "The agreement words on the pay page are waiting for Abraham's approval, so this can't be turned on yet." };
  if (on && !process.env.SOLA_API_KEY) return { error: "SOLA_API_KEY isn't in Vercel, so Sola can't charge a saved card." };
  await db
    .insert(schema.appSettings)
    .values({ key: SAVED_CARD_KEY, value: { on } as never, updatedAt: new Date(), updatedBy: userId })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value: { on } as never, updatedAt: new Date(), updatedBy: userId } });
  await db.insert(schema.auditLog).values({ action: "settings.saved_card_charge", entityType: "settings", entityId: SAVED_CARD_KEY, userId, after: { on } });
  return { ok: true };
}

/** The pay page shows the box only when the option is On (which needs the approved words). */
export const savedCardOffered = savedCardOn;

/** The customer ticked the box (recorded on every day paid together, with the exact words, time and IP). */
export async function recordSavedCardAgreement(orderIds: number[], words: string, ip: string | null, userAgent: string | null) {
  for (const id of orderIds) await db.insert(schema.auditLog).values({ action: "order.saved_card_agreed", entityType: "order", entityId: String(id), after: { words, ip, userAgent } });
}

async function agreed(orderIds: number[]): Promise<boolean> {
  if (!orderIds.length) return false;
  const r = await db.execute(sql`SELECT 1 FROM audit_log WHERE action = 'order.saved_card_agreed' AND entity_id IN (${sql.join(orderIds.map((i) => sql`${String(i)}`), sql`, `)}) LIMIT 1`);
  return r.rows.length > 0;
}

const keyFor = (orderId: number) => `saved_card:order:${orderId}`;
type Stored = { enc: string; last4: string | null; cardType: string | null; savedAt: string };

/**
 * Sola's approved notice for a booking whose customer ticked the box: Sola's card token is kept (encrypted) on each day
 * of the booking. Nothing is kept while the option is Off or without the customer's tick.
 */
export async function keepSolaToken(orderIds: number[], token: string | null | undefined, last4: string | null, cardType: string | null): Promise<boolean> {
  try {
    return await keepToken(orderIds, token, last4, cardType);
  } catch (e) {
    console.error("[saved card] not kept", (e as Error).message); // never the token
    return false;
  }
}

async function keepToken(orderIds: number[], token: string | null | undefined, last4: string | null, cardType: string | null): Promise<boolean> {
  if (!token || !(await savedCardOn()) || !(await agreed(orderIds))) return false;
  const v: Stored = { enc: encryptValue(token), last4, cardType, savedAt: new Date().toISOString() };
  for (const id of orderIds)
    await db
      .insert(schema.appSettings)
      .values({ key: keyFor(id), value: v as never, updatedAt: new Date() })
      .onConflictDoUpdate({ target: schema.appSettings.key, set: { value: v as never, updatedAt: new Date() } });
  await db.insert(schema.auditLog).values({ action: "order.saved_card_kept", entityType: "order", entityId: String(orderIds[0]), after: { orders: orderIds, last4 } });
  return true;
}

/** The saved card on this booking (last 4 only), or null. */
export async function savedCardFor(orderId: number): Promise<{ last4: string | null } | null> {
  const [r] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, keyFor(orderId))).limit(1);
  const v = r?.value as Stored | null;
  return v?.enc ? { last4: v.last4 } : null;
}

/**
 * Owner's OK on one charge: the exact amount shown is charged to the saved card through Sola (cc:sale with the token),
 * only if it is still exactly the balance due for the added items. Recorded like a Sola payment.
 */
export async function chargeSavedCard(orderId: number, cents: number, ownerId: number | null, fetcher: typeof fetch = fetch): Promise<{ ok: boolean; message: string }> {
  const pm = await import("@/lib/preview-money");
  if (await pm.previewBlocksMoney()) return { ok: false, message: pm.PREVIEW_MONEY_MESSAGE };
  if (!(await savedCardOn())) return { ok: false, message: "Charging a saved card is turned off (Settings > Payments)." };
  const [r] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, keyFor(orderId))).limit(1);
  const v = r?.value as Stored | null;
  if (!v?.enc) return { ok: false, message: "No saved card on this booking." };
  const { getPaymentGroup, markGroupPaid, orderNumber } = await import("@/lib/orders");
  const g = await getPaymentGroup(orderId);
  if (!g) return { ok: false, message: "Order not found." };
  const due = Math.max(0, g.due);
  if (!Number.isInteger(cents) || cents <= 0 || cents !== due) return { ok: false, message: `Not charged. The balance due is now $${(due / 100).toFixed(2)}; open the order again to see the exact amount.` };
  const key = process.env.SOLA_API_KEY;
  if (!key) return { ok: false, message: "SOLA_API_KEY isn't in Vercel." };
  // one charge at a time per booking (a second press within 30 seconds is refused)
  const recent = await db.execute(sql`SELECT 1 FROM audit_log WHERE action = 'order.saved_card_charge_try' AND entity_id = ${String(orderId)} AND created_at > now() - interval '30 seconds' LIMIT 1`);
  if (recent.rows.length) return { ok: false, message: "A charge was just sent. Wait a moment and open the order again." };
  // Card statuses Q3 (open question, Admin setting Off by default): while an earlier saved-card charge waits for Sola's
  // records it is not counted yet, so the balance still shows due: a second charge is refused (nobody is charged twice)
  const waitOn = await savedCardWaitsForSola();
  if (waitOn) {
    const pend = await db.execute(sql`SELECT after->>'solaRef' AS ref FROM audit_log WHERE action = 'payment.card_approved' AND entity_id = ${String(orderId)} AND after->>'source' = 'saved card' AND created_at > now() - interval '24 hours'`);
    const refs = (pend.rows as { ref: string | null }[]).map((r) => r.ref).filter((r): r is string => Boolean(r));
    if (refs.length) {
      const { refsSeen } = await import("@/lib/sola-confirm");
      const seen = await refsSeen(refs);
      if (refs.some((r) => !seen.has(r))) return { ok: false, message: "Not charged. An earlier saved-card charge is waiting for Sola's records (Card Approved); open the order again in a few minutes." };
    }
  }
  // Books Spec P0-1 (Dec 3, 2026): Books' Money Guard, right before Sola is asked (Off = today: does nothing)
  try {
    await (await import("@/lib/money-approval")).requireMoneyApproval("charge", { orderId, amountCents: cents, userId: ownerId });
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Stopped by the Money Guard. Nothing was charged." };
  }
  await db.insert(schema.auditLog).values({ userId: ownerId, action: "order.saved_card_charge_try", entityType: "order", entityId: String(orderId), after: { cents, last4: v.last4 } });
  let j: { xResult?: string; xRefNum?: string; xError?: string; xStatus?: string; xMaskedCardNumber?: string };
  try {
    const res = await fetcher("https://x1.cardknox.com/gatewayjson", {
      method: "POST",
      signal: AbortSignal.timeout(25_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ xKey: key, xVersion: "5.0.0", xSoftwareName: BUSINESS_NAME, xSoftwareVersion: "1.0", xCommand: "cc:sale", xToken: decryptValue(v.enc), xAmount: (cents / 100).toFixed(2), xInvoice: `HU-${orderNumber(orderId)}`, xDescription: `${BUSINESS_NAME} order #${orderNumber(orderId)}: added items` }),
    });
    j = await res.json().catch(() => ({}));
  } catch (e) {
    await db.insert(schema.auditLog).values({ userId: ownerId, action: "order.saved_card_unknown", entityType: "order", entityId: String(orderId), after: { cents, error: (e as Error).message } });
    return { ok: false, message: "Sola did not answer. Check Sola before charging again (it may have gone through)." };
  }
  if (j.xResult !== "A" || !j.xRefNum) {
    await db.insert(schema.auditLog).values({ userId: ownerId, action: "order.saved_card_declined", entityType: "order", entityId: String(orderId), after: { cents, error: j.xError || j.xStatus || null } });
    return { ok: false, message: `Not charged: ${j.xError || j.xStatus || "declined"}. Send the payment link instead.` };
  }
  if (waitOn) {
    // Q3, setting On: Card Approved until the sale is found in Sola's records (the 5-minute Sola watch and the order
    // checks record it for Sola's own amount, as any Sola sale); nothing counted now
    await db.insert(schema.auditLog).values({ userId: ownerId, action: "payment.card_approved", entityType: "order", entityId: String(orderId), after: { solaRef: j.xRefNum, cents, source: "saved card", note: "Sola returned approved for the saved card; counted once Sola's records show it." } });
    await db.insert(schema.auditLog).values({ userId: ownerId, action: "order.saved_card_charged", entityType: "order", entityId: String(orderId), after: { cents, solaRef: j.xRefNum, last4: v.last4, ownerOk: true, waitsForSola: true } });
    const found = await (await import("@/lib/sola-confirm")).confirmFromSolaQuick(orderId, "saved card charge").catch(() => null);
    if (found?.result === "recorded") return { ok: true, message: `Charged $${(cents / 100).toFixed(2)} to the saved card ending ${v.last4 ?? "(not known)"}; found in Sola's records.` };
    return { ok: true, message: `Card Approved: $${(cents / 100).toFixed(2)} on the saved card ending ${v.last4 ?? "(not known)"} (Sola ref ${j.xRefNum}). It is counted as paid once Sola's records show it, within a few minutes.` };
  }
  await markGroupPaid(orderId, cents, "sola", j.xRefNum, { userId: ownerId }); // B-45: who charged it
  const { recordPaymentResult } = await import("@/lib/payment-result");
  await recordPaymentResult(
    g.orders.map((d) => d.order.id),
    "approved",
    v.last4,
    j.xRefNum,
    new Date(),
    v.cardType,
  );
  await db.insert(schema.auditLog).values({ userId: ownerId, action: "order.saved_card_charged", entityType: "order", entityId: String(orderId), after: { cents, solaRef: j.xRefNum, last4: v.last4, ownerOk: true } });
  return { ok: true, message: `Charged $${(cents / 100).toFixed(2)} to the saved card ending ${v.last4 ?? "(not known)"}.` };
}

/** For tests and Admin: drop saved tokens of these orders (a cancelled booking). */
export async function forgetSavedCard(orderIds: number[]) {
  if (orderIds.length) await db.delete(schema.appSettings).where(inArray(schema.appSettings.key, orderIds.map(keyFor)));
}
