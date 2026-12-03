"use server";

import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { checkEventDate, dayInfo } from "@/lib/jewish-calendar";
import { staffMutze } from "@/lib/staff-mutze";
import { pickupDateFor } from "@/lib/availability";
import { addDays, isValidISO, todayISO } from "@/lib/dates";
import { editOrderItems, orderNumber, upsertCustomer } from "@/lib/orders";
import { toE164 } from "@/lib/phone";
import { dualDate } from "@/lib/dual-date";
import { isDbId } from "@/lib/db-id";
import { addOnly, addOnlyFor, canEditOrder, describeEdit, editMoney, editOwnerOnly, editRights } from "@/lib/edit-order";
import { formatPhone } from "@/lib/phone";
const formatPhoneOrEmpty = (p: string | null) => (p ? formatPhone(p) : "");
import { availabilityFor } from "./actions";

export type EditResult = {
  ok: boolean;
  message: string;
  orderId?: number;
  /** new plan WF-4.4: the order's new last-changed time, so this person's next save is not taken for someone else's */
  loadedAt?: string;
  /** still due after the edit: only the added items (with their delivery and tax change), never the whole total again */
  chargeCents?: number;
  /** kept above the new total (an item taken off): never refunded by itself, staff are asked */
  refundCents?: number;
  /** the refund question in Abraham's words (refundQuestion), when a card refund is possible */
  refundQuestion?: string;
  /** the amount the refund question asks about (never more than the card payment can give back) */
  refundQuestionCents?: number;
  cardLast4?: string | null;
  paidCents?: number;
  /** Q23: a new payment link for the added amount only was sent to the customer (true), or why not (the message) */
  payLinkSent?: boolean;
  /** Q23: the Owner may charge the booking's saved card (option On, card saved): its last 4 */
  savedCardLast4?: string | null;
  /** Deep check A-10: the new phone belongs to another customer; staff choose to move the booking or keep it */
  customerQuestion?: { otherName: string; otherId: number; currentName: string };
};

/**
 * New booking's "N available" while editing an order: this order's own units count as free on the days it already
 * holds (the save checks it exactly, inside one locked transaction).
 */
export async function availabilityForEdit(orderId: number, date: string, thuSun = false): Promise<Record<string, number>> {
  await requireAdmin();
  const base = await availabilityFor(date, thuSun);
  if (!isDbId(orderId) || !isValidISO(date)) return base;
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o || o.status === "CANCELLED") return base;
  const s = await getSettings();
  const pickup = thuSun && new Date(`${date}T12:00:00Z`).getUTCDay() === 4 ? addDays(date, 4) : pickupDateFor(date, s);
  // the days a unit is out: delivery day up to (not including) the pickup day; both ranges overlap = its units are back
  const overlaps = date < (o.pickupDate > o.eventDate ? o.pickupDate : addDays(o.eventDate, 1)) && o.eventDate < (pickup > date ? pickup : addDays(date, 1));
  if (!overlaps) return base;
  const lines = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
  const out = { ...base };
  for (const l of lines) out[l.productId] = (out[l.productId] ?? 0) + l.qty;
  return out;
}

/**
 * Save an edited order (Abraham, Nov 30, 2026, 10:05 PM ET): the same order (same order number), never a new one. The
 * same checks as a new booking (date, items, name, phone, address), the stock checked for the new items and dates
 * without this order's own units, repriced with the same rules, logged in the order's history and the audit log. Money
 * is never charged or refunded here: the difference is returned for staff to charge (only what was added) or refund
 * (after the refund question).
 */
export async function editOrderAction(
  orderId: number,
  input: { date: string; items: Record<string, number>; name: string; phone: string; email: string; address: string; deliveryTime: string; notes: string; thuSun?: boolean; customerChoice?: "move" | "keep"; loadedAt?: string; /** A458: the setup surface (sent only while surfaceAccessoriesOn is On; "" = none) */ surface?: string },
): Promise<EditResult> {
  if (!isDbId(orderId)) return { ok: false, message: "Order not found." };
  {
    // the same rule as a new booking: nothing is booked or changed on Shabbos or Yom Tov (candle lighting to Rabbeinu Tam)
    const { bookingLock } = await import("@/lib/jewish-calendar");
    const lock = bookingLock((await import("@/lib/clock")).calendarNow(), await getSettings());
    const { writtenShabbos } = await import("@/lib/written-shabbos");
    if (lock.locked) return { ok: false, message: writtenShabbos(`Booking is closed on ${lock.reason}. It opens again after ${lock.reason}.`) };
  }
  const session = await requireAdmin();
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  const editSt = (await (await import("@/lib/setting-options")).settingsForOrder(orderId, "admin")) as unknown as Record<string, unknown>;
  const rights = await editRights(session, editSt);
  // decided item A28: with Edit Order: Owner Only on, a Secretary cannot edit
  if (session.role !== "owner" && editOwnerOnly(editSt)) return { ok: false, message: "Only the Owner can edit orders now (All Settings, Bookings: Edit Order: Owner Only)." };
  if (!canEditOrder(session.role, o.status, editSt, rights)) return { ok: false, message: session.role === "owner" || session.role === "secretary" ? addOnly(o.status) ? editSt.editDeliveredOrders === "no" ? "Editing Delivered and Picked-up orders is turned off (All Settings, Bookings)." : "Only the Owner, or someone the Owner allowed (Staff > Roles: Edit Order on Delivered or Picked-up orders), can do this." : o.status === "HOLD" ? "This order is still being booked (a phone cart). Wait until it is booked, then edit it." : "This order can't be edited (it is cancelled)." : "Only the Owner and the Secretary can edit an order." };
  if (editSt.orderEditConflictCheckOn === true || editSt.orderEditConflictCheckOn === "true") {
    const conflict = await (await import("@/lib/edit-order")).editConflict(o, input.loadedAt);
    if (conflict) return { ok: false, message: conflict };
  }
  {
    // Difference D-6 (Main proof part 1): the lock option, Off by default (today: no lock)
    const eo = await import("@/lib/edit-order");
    if (eo.orderEditLockOn(editSt)) {
      const holder = await eo.editLockedBy(orderId, session.userId ?? null);
      if (holder) return { ok: false, message: `Not saved. ${holder.name} opened this order to edit first, at ${holder.at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })}. It stays theirs until they save or ${eo.EDIT_PRESENCE_MINUTES} minutes have passed. Nothing was changed.` };
    }
  }
  const s = await getSettings();
  // before, for the history (and the add-only check)
  const beforeLines = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
  const [cBefore] = o.customerId ? await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1) : [];
  const qtyOf = (lines: { productId: number; qty: number }[]) => lines.reduce<Record<string, number>>((m, l) => ((m[l.productId] = (m[l.productId] ?? 0) + l.qty), m), {});
  // Add items (Abraham, Nov 30, 10:35 PM ET): a delivered or picked-up order only gets more items; its date and customer stay
  const onlyAdd = addOnlyFor(o.status, rights);
  if (onlyAdd) {
    const was = qtyOf(beforeLines);
    if (Object.entries(was).some(([id, q]) => Number(input.items[id] ?? 0) < q)) return { ok: false, message: "Not saved. This order was already delivered, so items can only be added (none taken off or lowered)." };
    input = { ...input, date: o.eventDate, name: cBefore?.name || input.name, phone: formatPhoneOrEmpty(o.textPhone || cBefore?.phone || null), email: cBefore?.email ?? "", address: o.deliveryAddress ?? "", thuSun: false };
  }
  if (!isValidISO(input.date)) return { ok: false, message: "Pick an event date." };
  // Admin deep audit (Dec 1, 2026): a day of a booking over several days (one payment group, one delivery charge) keeps
  // its date here; moving it could land on another day of the same booking. Its items can still be changed.
  if (o.paymentGroupId && input.date !== o.eventDate) return { ok: false, message: "Not saved. This day is booked together with other days (one payment), so its date can't be moved here. Its items can still be changed." };
  if (input.date < todayISO() && input.date !== o.eventDate) return { ok: false, message: "That date is in the past." };
  const dateCheck = onlyAdd ? { ok: true, message: null } : checkEventDate(input.date, s);
  const mutze = dateCheck.ok ? null : staffMutze(input.date, s as never);
  if (!dateCheck.ok && !mutze?.ok) return { ok: false, message: dateCheck.message ?? "We're closed on that day." };
  const items = Object.entries(input.items)
    .map(([id, qty]) => ({ productId: Number(id), qty: Number(qty) }))
    .filter((i) => i.qty !== 0);
  if (items.some((i) => !Number.isInteger(i.qty) || i.qty < 1 || i.qty > 99 || !Number.isInteger(i.productId))) return { ok: false, message: "Each quantity must be a whole number from 1 to 99." };
  if (!items.length) return { ok: false, message: "Add at least one item." };
  if (!input.name.trim()) return { ok: false, message: "Enter the customer's name." };
  const phone = input.phone ? toE164(input.phone) : null;
  if (input.phone && !phone) return { ok: false, message: "Phone number doesn't look right." };
  {
    const { addressProblem } = await import("@/lib/order-pricing");
    const problem = await addressProblem(input.address.trim() || null, s, input.date);
    if (problem) return { ok: false, message: `Not saved. ${problem}` };
  }
  const thuSun = Boolean(input.thuSun) && Boolean(s.offerThuSunOn) && new Date(`${input.date}T12:00:00Z`).getUTCDay() === 4 && !(await import("@/lib/holiday-rentals")).thuSunBlocked(input.date, s as never, (iso) => dayInfo(iso, s).closed);
  const pickupDate = onlyAdd ? o.pickupDate : thuSun ? addDays(input.date, 4) : mutze?.ok ? mutze.pickupDate : pickupDateFor(input.date, s);

  const before = { date: o.eventDate, pickup: o.pickupDate, items: qtyOf(beforeLines), name: cBefore?.name ?? "", phone: o.textPhone || cBefore?.phone || "", email: cBefore?.email ?? "", address: o.deliveryAddress ?? "", notes: o.notes ?? "", totalCents: o.totalCents };

  // Deep check A-10 (Dec 3, 2026): with the Owner's switch on, a phone that belongs to another customer is asked about
  // first (move the booking to that customer, or keep it and change only the phone on the order); Off = today (moves)
  let keepCustomer = false;
  if (!onlyAdd && phone && o.customerId && (editSt.askBeforeMoveCustomer === true || editSt.askBeforeMoveCustomer === "true")) {
    const [other] = await db.select({ id: schema.customers.id, name: schema.customers.name }).from(schema.customers).where(eq(schema.customers.phone, phone)).limit(1);
    if (other && other.id !== o.customerId) {
      if (input.customerChoice === "keep") keepCustomer = true;
      else if (input.customerChoice !== "move") {
        const cur = cBefore?.name || "this customer";
        const on = other.name || "another customer";
        return { ok: false, message: `This phone belongs to ${on} (customer number ${other.id}). Move this booking to ${on}, or keep it on ${cur} and only change the phone on the order?`, customerQuestion: { otherName: on, otherId: other.id, currentName: cur } };
      }
    }
  }
  // New plan WF-12 (orderFieldHistoryOn, Off = nothing): the fields "order.edited" below does not keep (delivery time)
  const fieldTrack = await (await import("@/lib/order-field-history")).trackOrderFields(orderId, { by: session.userId ?? null, via: "admin", skip: (await import("@/lib/order-field-history")).KEPT_BY_EDIT_ORDER });
  // Audit (Dec 3, 2026): a save that changes no item, day or address (notes, a phone, a name) does not price the order
  // again, so a paid order is never repriced or sent a payment link for a typo fix
  const sameQty = (a: Record<string, number>, b: Record<string, number>) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
  const reprice = !(sameQty(qtyOf(beforeLines), qtyOf(items)) && input.date === o.eventDate && pickupDate === o.pickupDate && (o.deliveryAddress ?? "") === input.address.trim());
  // New plan A458 (surfaceAccessoriesOn, Off = the form sends no surface and nothing changes): the surface picked here
  const SR = await import("@/lib/surface-rules");
  const surfaceChanged = input.surface !== undefined && SR.surfaceOf(input.surface) !== SR.surfaceOf(((o.eventDetails ?? {}) as Record<string, unknown>).surfaceKey);
  const r = reprice
    ? await editOrderItems(orderId, { items, eventDate: input.date, pickupDate, ...(surfaceChanged ? { surface: input.surface || null } : {}), userId: session.userId ?? null })
    : surfaceChanged
      ? await (async () => {
          const sr = await (await import("@/lib/surface-accessories")).setOrderSurface(orderId, input.surface || null, session.userId ?? null);
          return sr.ok ? ({ ok: true, orderId } as const) : ({ ok: false, reason: "unavailable", free: 0, message: sr.message } as const);
        })()
      : ({ ok: true, orderId } as const);
  if (!r.ok) {
    if ("previewGuard" in r) return { ok: false, message: (await import("@/lib/preview-write-guard")).PREVIEW_WRITE_MESSAGE }; // WF-4
    if (r.reason === "unavailable" && r.message) return { ok: false, message: `Not saved. Not enough units available for ${dualDate(input.date)}: ${r.message}. The order was not changed.` };
    if (r.reason === "unavailable") return { ok: false, message: `Not saved. Not enough units available for ${dualDate(input.date)} (only ${r.free} left of one item). The order was not changed.` };
    if (r.reason === "needs_maze") return { ok: false, message: "Not saved. The additional laser gun packs go only with an inflatable maze on the same booking." };
    if (r.reason === "inactive") return { ok: false, message: "Not saved. One of the items is no longer in the Catalog." };
    return { ok: false, message: "Not saved. The order was not changed." };
  }
  // Deep check A-09 (Dec 3, 2026): customer, order fields, pricing and units are one change. If any step fails, the
  // order, its items, its customer and its units are put back as they were ("Not saved. Nothing was changed.")
  const { ensurePriced, pricingProblem } = await import("@/lib/order-pricing");
  let customerId: number | null = o.customerId;
  let addressChanged = false;
  let priced = false;
  try {
    // the customer: the same rule as a new booking (found by phone, else a new record); the order's text number follows
    customerId = keepCustomer && o.customerId ? o.customerId : await upsertCustomer(db, { name: input.name.trim(), phone, email: input.email.trim() || null, address: input.address.trim() || null });
    addressChanged = (o.deliveryAddress ?? "") !== input.address.trim();
    await db
      .update(schema.orders)
      .set({
        customerId,
        ...((o.textPhone || keepCustomer) && phone && phone !== o.textPhone ? { textPhone: phone } : {}),
        deliveryAddress: input.address.trim() || null,
        deliveryTime: deliveryTimeAfterEdit(onlyAdd, mutze?.ok ? mutze.deliveryLabel : null, input.deliveryTime || o.deliveryTime || null),
        notes: input.notes.trim() || null,
        // repriced with the same rules as a new booking (items, offer, delivery, tax, services), only when it changed
        ...(reprice ? { totalCents: null } : {}),
        ...(addressChanged ? { deliveryZone: null, deliveryFeeCents: 0, taxCents: 0 } : {}),
        updatedAt: new Date(),
      })
      .where(eq(schema.orders.id, orderId));
    // open question Q3 (editAddKeepDeliveryOn, Off = priced again as today): only items added to a paid booking, on the
    // same days and address: the delivery charge the customer paid stays
    const was = qtyOf(beforeLines);
    const now = qtyOf(items);
    const onlyAdded = Object.entries(was).every(([id, q]) => (now[id] ?? 0) >= q) && Object.entries(now).some(([id, q]) => q > (was[id] ?? 0));
    const keepDelivery = (s as unknown as Record<string, unknown>).editAddKeepDeliveryOn === true && reprice && o.paidCents > 0 && o.totalCents !== null && onlyAdded && input.date === o.eventDate && pickupDate === o.pickupDate && !addressChanged;
    priced = await ensurePriced(orderId, keepDelivery ? { keepDeliveryCents: o.deliveryFeeCents } : {});
    // units: a booking that holds units gets them again for the new items and days
    const { assignUnits, holdsUnits, releaseUnits } = await import("@/lib/units");
    // a full edit of a Delivered order (A-01 full-edit right) books its units again like a confirmed one
    if (["CONFIRMED", "NEEDS_ATTENTION"].includes(o.status) || (addOnly(o.status) && !onlyAdd && holdsUnits(o))) {
      await releaseUnits(orderId);
      await assignUnits(orderId);
    } else if (holdsUnits(o)) {
      // deep check A-08 (Dec 3, 2026): items added to a Delivered or partly paid order get units; the units already out
      // with the customer are never moved
      await assignUnits(orderId);
    }
  } catch (e) {
    console.error("[edit order] failed, putting the order back", e);
    // audit (Dec 3, 2026): when putting the order back fails too, staff are not told "Nothing was changed"
    const back = await restoreEdit(o, beforeLines, cBefore ?? null).catch((x) => (console.error("[edit order] restore failed", x), null));
    if (back === null) return { ok: false, message: "Not saved, and the order could not be put back as it was. Open the order and check its items, day and total." };
    if (!back) return { ok: false, message: `Not saved, and the order could not be put back on ${dualDate(o.eventDate)} because that day is no longer free. It stays on ${dualDate(input.date)} with the new items. See its history and check it.` };
    return { ok: false, message: "Not saved. Nothing was changed." };
  }
  const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  const afterLines = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
  const prods = await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products);
  const names = Object.fromEntries(prods.map((p) => [String(p.id), p.name]));
  const afterSnap = { date: after.eventDate, pickup: after.pickupDate, items: qtyOf(afterLines), name: input.name.trim(), phone: phone ?? "", email: input.email.trim(), address: input.address.trim(), notes: input.notes.trim(), totalCents: after.totalCents };
  const changes = describeEdit(before, afterSnap, names);
  const money = editMoney(after);
  const who = session.name ?? (session.role === "owner" ? "Owner" : "Secretary");
  const moneyLine = money.chargeCents > 0 ? `; $${(money.chargeCents / 100).toFixed(2)} due for the added items` : money.refundCents > 0 ? `; $${(money.refundCents / 100).toFixed(2)} paid above the new total (not refunded by itself)` : "";
  // Long list item 2 (Abraham, Dec 2, 2026): order 11001 showed three "Order edited: no changes" lines; a save that
  // changed nothing adds no history line (the audit log below still records the save)
  if (changes.length || moneyLine) await db.insert(schema.orderStatusHistory).values({ orderId, fromStatus: null, toStatus: after.status, userId: session.userId ?? null, reason: `Order edited by ${who}: ${changes.join("; ")}${moneyLine}`.slice(0, 1000) });
  await db.insert(schema.auditLog).values({
    userId: session.userId ?? null,
    action: "order.edited",
    entityType: "order",
    entityId: String(orderId),
    before: { ...before, paidCents: o.paidCents },
    after: { ...afterSnap, paidCents: after.paidCents, changes, chargeCents: money.chargeCents, refundCents: money.refundCents, charged: 0, refunded: 0 },
  });
  await fieldTrack?.done();
  revalidatePath("/admin", "layout");

  let message = `Saved order number ${orderNumber(orderId)}.`;
  // Deep audit (Dec 1, 2026): a payment link still open (waiting for payment, hold not ended) has the old amount; the
  // customer paying it would leave the order short, so staff are told to send it again (as the Services box says)
  if (after.status === "PENDING_PAYMENT" && after.holdExpiresAt && after.holdExpiresAt > new Date() && after.totalCents !== o.totalCents) message += " A payment link is open with the old amount: send the payment link again so the customer pays the new total.";
  if (!priced) message += ` Not priced yet: ${(await pricingProblem(orderId)) ?? "check the address."}`;
  let refundQuestion: string | undefined;
  let refundQuestionCents: number | undefined;
  if (money.refundCents > 0) {
    const { cardRefundTarget, refundQuestion: question } = await import("@/lib/refunds");
    const target = await cardRefundTarget(after).catch(() => null);
    if (target && target.leftCents > 0) {
      refundQuestionCents = Math.min(money.refundCents, target.leftCents);
      refundQuestion = question(refundQuestionCents, after.cardLast4);
    }
  }
  // Q23 (Hark for Abraham, Dec 1, 2026, 11:46 PM ET): items added to a booking already paid (or partly paid): the customer
  // gets a NEW payment link for the added amount only (the existing link, text and rules); no saved card is charged here
  let savedCardLast4: string | null | undefined;
  // Books deep check B-21 (Dec 3, 2026): the Owner, or someone with Staff > Roles "Money and charges" (was the Owner only)
  if (money.chargeCents > 0 && (await (await import("@/lib/staff-perms")).can(session, "action:charge"))) {
    const sc = await import("@/lib/saved-card");
    if (await sc.savedCardOn()) savedCardLast4 = (await sc.savedCardFor(orderId))?.last4 ?? undefined;
  }
  // Payments open question PA-04 (Dec 2, 2026): how the added amount is collected (Admin selector, default "link", today).
  // Nothing is ever charged by itself: "chargeNow" and "savedCard" only leave the Charge buttons below for staff to press.
  let payLinkSent: boolean | undefined;
  if (money.chargeCents > 0 && o.paidCents > 0) {
    const mode = editOrderCollectMode(((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).editOrderAddedCollect);
    const sendLink = mode === "link" || (mode === "savedCard" && !savedCardLast4);
    if (sendLink) {
      const { sendPayLinkAction } = await import("../orders/actions");
      const sent = await sendPayLinkAction(orderId);
      payLinkSent = sent.ok;
      message += sent.ok ? ` New payment link for the added items sent to the customer: ${sent.message}.` : ` No new payment link sent: ${sent.message}`;
    } else {
      payLinkSent = false;
      message += mode === "balanceDue" ? " No payment link sent (Admin setting: balance due). The balance shows on the order to collect later." : mode === "savedCard" ? " No payment link sent (Admin setting: saved card). Charge the saved card below." : " No payment link sent (Admin setting: charge card now). Charge the card below.";
    }
  }
  return { ok: true, message, orderId, loadedAt: new Date((await db.select({ u: schema.orders.updatedAt }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1))[0]?.u ?? Date.now()).toISOString(), chargeCents: money.chargeCents, refundCents: money.refundCents, refundQuestion, refundQuestionCents, cardLast4: after.cardLast4, paidCents: after.paidCents, payLinkSent, savedCardLast4 };
}

/**
 * Deep audit (Dec 1, 2026): the delivery time after an edit. A Mutze Shabbos day gets its own Saturday-night time (the
 * same as New booking); moved off it, the old "Mutze Shabbos, delivery from ..." time is cleared (it would have stayed on
 * a weekday); a delivered order (add items only) keeps its time.
 */
function deliveryTimeAfterEdit(onlyAdd: boolean, mutzeLabel: string | null, current: string | null): string | null {
  if (onlyAdd) return current;
  if (mutzeLabel) return mutzeLabel;
  return /^Mutze Shabbos\b/i.test(current ?? "") ? null : current;
}

/** PA-04: the Edit Order collect choice; anything unknown is "link" (today). */
function editOrderCollectMode(v: unknown): "link" | "chargeNow" | "savedCard" | "balanceDue" {
  return v === "chargeNow" || v === "savedCard" || v === "balanceDue" ? v : "link";
}

/** Fields a payment, a refund or the payment link changes: never put back by a failed edit (audit, Dec 3, 2026). */
const PAYMENT_FIELDS = ["status", "paidCents", "refundedCents", "refundDueAgainCents", "paymentMethod", "solaRefNum", "paymentResult", "paymentResultAt", "cardLast4", "stripePaymentId", "paidNoticeRef", "holdExpiresAt", "linkOpenedAt", "linkHoldKind", "linkRemoved"] as const satisfies readonly (keyof typeof schema.orders.$inferSelect)[];

class OldDayTaken extends Error {}

/**
 * Deep check A-09: the order, its items, its customer and its units exactly as they were before a failed edit.
 * Main's CR-11 audit (Dec 3, 2026): the move was already saved, so the old day may have been booked in the gap. The
 * order row and the stock are locked the same way as Edit Order (order, then lockStock in id order) and the old items
 * are checked on the old days; if they no longer fit, the order is left where the edit put it (never two bookings on
 * one unit), its history says so and a confirmed order is set to Needs Attention. Returns false in that case.
 */
async function restoreEdit(o: typeof schema.orders.$inferSelect, lines: (typeof schema.orderItems.$inferSelect)[], c: typeof schema.customers.$inferSelect | null): Promise<boolean> {
  try {
    await restoreEditTx(o, lines, c);
  } catch (e) {
    if (!(e instanceof OldDayTaken)) throw e;
    const [now] = await db.select({ status: schema.orders.status, eventDate: schema.orders.eventDate }).from(schema.orders).where(eq(schema.orders.id, o.id)).limit(1);
    const flag = now?.status === "CONFIRMED";
    const note = `Edit Order failed after the move, and the order could not be put back on ${o.eventDate}: ${e.message}. It stays on ${now?.eventDate ?? "the new day"} with the new items. `;
    await db.update(schema.orders).set({ ...(flag ? { status: "NEEDS_ATTENTION" as const } : {}), updatedAt: new Date(), notes: sql`COALESCE(${schema.orders.notes}, '') || ${note}` }).where(eq(schema.orders.id, o.id));
    await db.insert(schema.orderStatusHistory).values({ orderId: o.id, fromStatus: flag ? "CONFIRMED" : null, toStatus: flag ? "NEEDS_ATTENTION" : (now?.status ?? o.status), userId: null, reason: note.trim().slice(0, 1000) });
    await db.insert(schema.auditLog).values({ action: "order.edit_restore_refused", entityType: "order", entityId: String(o.id), before: { eventDate: o.eventDate, pickupDate: o.pickupDate }, after: { eventDate: now?.eventDate ?? null, reason: e.message } });
    // audit: the order stays on the new day with the new items, so it is priced for them (a pricing failure leaves it
    // "Not priced yet", as the order page shows)
    await (await import("@/lib/order-pricing")).ensurePriced(o.id).catch((x) => console.error("[edit order] pricing after a refused restore failed", x));
    const u = await import("@/lib/units");
    if (u.holdsUnits(o)) await u.assignUnits(o.id, { quiet: true });
    return false;
  }
  const u = await import("@/lib/units");
  await u.releaseUnits(o.id);
  if (u.holdsUnits(o)) await u.assignUnits(o.id, { quiet: true });
  return true;
}

async function restoreEditTx(o: typeof schema.orders.$inferSelect, lines: (typeof schema.orderItems.$inferSelect)[], c: typeof schema.customers.$inferSelect | null) {
  await db.transaction(async (tx) => {
    // Audit (Dec 3, 2026): with the order locked; what the edit changed is put back, never what a payment or a
    // refund changed meanwhile (money received, its status and card details stay as they are now)
    await tx.execute(sql`SELECT id FROM orders WHERE id = ${o.id} FOR UPDATE`);
    const [cur] = await tx.select({ eventDate: schema.orders.eventDate, pickupDate: schema.orders.pickupDate }).from(schema.orders).where(eq(schema.orders.id, o.id)).limit(1);
    const curLines = await tx.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, o.id));
    const { lockStock } = await import("@/lib/stock-lock");
    await lockStock(tx as never, [...new Set([...lines.map((l) => l.productId), ...curLines.map((l) => l.productId)])].sort((a, b) => a - b));
    await tx.delete(schema.orderItems).where(eq(schema.orderItems.orderId, o.id));
    // CR-11: the old items must still fit on the old days (only what the edit took away is checked when the days are the same)
    const sum = (ls: { productId: number; qty: number }[]) => ls.reduce((m, l) => m.set(l.productId, (m.get(l.productId) ?? 0) + l.qty), new Map<number, number>());
    const was = sum(lines);
    const nowQ = sum(curLines);
    const sameDays = cur?.eventDate === o.eventDate && (cur?.pickupDate ?? null) === (o.pickupDate ?? null);
    const { checkBookable } = await import("@/lib/availability");
    const names = new Map((await tx.select({ id: schema.products.id, name: schema.products.name, quantity: schema.products.quantity }).from(schema.products)).map((p) => [p.id, p]));
    for (const [productId, qty] of was) {
      if (sameDays && qty <= (nowQ.get(productId) ?? 0)) continue;
      const p = names.get(productId);
      const free = await checkBookable(productId, p?.quantity ?? 0, o.eventDate, tx as never, o.pickupDate ?? undefined);
      if (free < qty) throw new OldDayTaken(`${p?.name ?? "an item"} is no longer free on that day`);
    }
    if (lines.length) await tx.insert(schema.orderItems).values(lines);
    const order: Partial<typeof o> = { ...o };
    delete order.id;
    for (const k of PAYMENT_FIELDS) delete order[k];
    await tx.update(schema.orders).set(order).where(eq(schema.orders.id, o.id));
    if (c) {
      const cust: Partial<typeof c> = { ...c };
      delete cust.id;
      await tx.update(schema.customers).set(cust).where(eq(schema.customers.id, c.id));
    }
  });
}
