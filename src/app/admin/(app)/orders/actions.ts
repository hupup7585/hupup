"use server";
import { balanceDueCents } from "@/lib/balance-due";
import { isDbId } from "@/lib/db-id";

import { addDays, todayISO } from "@/lib/dates";

import { ensurePriced, pricingProblem } from "@/lib/order-pricing";

import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { ORDER_STATUSES, type OrderStatus } from "@/lib/db/schema";
import { recheckOrderLines } from "@/lib/recheck-lines";
import { lockStock } from "@/lib/stock-lock";
import { getOrderWithItems, markPaid, minutesFromNow, orderNumber, PAYMENT_HOLD_MINUTES, setOrderStatus } from "@/lib/orders";
import { payPageLink } from "@/lib/rental-terms";
import { sendOrderText } from "@/lib/notify";
import { parseMoneyToCents } from "@/lib/money";
import { BUSINESS_NAME } from "@/lib/config";
import { dualDate } from "@/lib/dual-date";
import { linkHoldMinutes } from "@/lib/settings";

class NoLongerFree extends Error {}

export type ActionResult = { ok: boolean; message: string };

// Code audit M2: NEEDS_ATTENTION holds its items too (availability counts it), so moving it on is not a re-booking
const OCCUPYING: OrderStatus[] = ["HOLD", "PENDING_PAYMENT", "CONFIRMED", "DELIVERED", "NEEDS_ATTENTION", "ON_HOLD"];

/** Deep check A2: this order was delivered at some point (its status history says so). */
async function wasDelivered(orderId: number): Promise<boolean> {
  const rows = (await db.execute(sql`SELECT 1 FROM order_status_history WHERE order_id = ${orderId} AND to_status IN ('DELIVERED', 'PICKED_UP') LIMIT 1`)).rows;
  return rows.length > 0;
}

export async function updateStatusAction(orderId: number, status: OrderStatus, reason = ""): Promise<ActionResult> {
  if (!isDbId(orderId)) return { ok: false, message: "Order not found" }; // deep check Nov 30 03:00 Z24: a crafted id never reaches the database
  const staff = await requireAdmin();
  if (!ORDER_STATUSES.includes(status)) return { ok: false, message: "Unknown status" };
  // Staff hold (Nov 26, 2026): put on hold, change or release only with the hold's own buttons (they need an end time)
  if (status === "ON_HOLD" || status === "HOLD_EXPIRED") return { ok: false, message: "Use Put on hold (with how long) or Release the hold instead." };
  // Tax exempt (Abraham, Nov 26, 2026, 9:57 PM): never delivered until the certificate file is attached
  if (status === "DELIVERED") {
    const [o] = await db.select({ taxExempt: schema.orders.taxExempt, exemptFileId: schema.orders.exemptFileId }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
    const { deliveryBlock } = await import("@/lib/tax-exempt");
    const block = deliveryBlock(o);
    if (block) return { ok: false, message: block };
  }
  const why = reason.trim().slice(0, 300);
  if (status === "CANCELLED" && !why) return { ok: false, message: "Please write the reason for cancelling." };
  const full = await getOrderWithItems(orderId);
  if (!full) return { ok: false, message: "Order not found" };
  // New plan WF-17 (orderStatusRulesOn, Off = today): a jump that skips a step is refused (and logged) before anything changes
  {
    const refused = await (await import("@/lib/order-status-rules")).checkStatusChange(orderId, status, { from: full.order.status, by: staff.userId ?? null, via: "admin" });
    if (refused) return { ok: false, message: refused };
  }
  // Deep check A-01 (Dec 3, 2026): confirming an order that was waiting (a hold, payment pending, on hold or needs
  // attention) is approving it: the "Approve orders" tick on Staff > Roles (the Secretary preset has it, as today)
  if (status === "CONFIRMED" && ["HOLD", "PENDING_PAYMENT", "ON_HOLD", "NEEDS_ATTENTION"].includes(full.order.status)) {
    const no = await (await import("@/lib/staff-perms")).actionRefusal(staff, "action:approveOrders");
    if (no) return { ok: false, message: no };
    // Deep check A-11 (Dec 3, 2026): with the Owner's switch on, confirming while money is still owed needs a reason,
    // kept in Status History (Off by default, as today)
    const st = (await (await import("@/lib/setting-options")).settingsForOrder(orderId, "admin")) as unknown as Record<string, unknown>;
    const due = (await import("@/lib/balance-due")).balanceDueCents(full.order);
    if ((st.confirmUnpaidNeedsReason === true || st.confirmUnpaidNeedsReason === "true") && due > 0 && !why) return { ok: false, message: "Why is it confirmed without payment? Write the reason first." };
  }
  // Hark's Admin list 5 (Nov 26, 2026): a delivered order is out with the customer; it can't be cancelled
  // Deep check A2 (Nov 27, 2026): also after the pickup, and never by moving it back to Confirmed first (any order that
  // was ever delivered, from its status history, can't be cancelled)
  if (status === "CANCELLED" && (["DELIVERED", "PICKED_UP"].includes(full.order.status) || (await wasDelivered(orderId)))) return { ok: false, message: "This order was already delivered, so it can't be cancelled. If it needs a refund or a change, handle it on the order (payments) and write a note." };
  // Extra check HD2 (Nov 27, 2026): the delivery order is kept. Delivered only from Confirmed (or Needs attention, checked
  // below) and not before the event day; Picked up only from Delivered. A mis-click on "Picked up" for next week's
  // order used to free its items for someone else, and an unpaid hold could be marked Delivered and never released.
  if (status === "DELIVERED" && full.order.status !== "DELIVERED") {
    // (a cancelled order brought straight back to Delivered is allowed: re-checked for stock below, units booked, M57)
    if (!["CONFIRMED", "NEEDS_ATTENTION", "CANCELLED"].includes(full.order.status)) return { ok: false, message: "Only a confirmed order can be marked delivered. Confirm it first." };
    // from the day before the event, like the Deliveries page (deep check 0600 M55)
    if (full.order.eventDate > addDays(todayISO(), 1)) return { ok: false, message: "This order's event is more than a day away, so it can't be marked delivered yet." };
  }
  if (status === "PICKED_UP" && full.order.status !== "PICKED_UP" && full.order.status !== "DELIVERED") return { ok: false, message: "Mark it delivered first." };
  // Audit D (Dec 3, 2026): the status rules (orderStatusRulesOn, Off = today) are checked here, before anything is
  // written, against the order's real current status; the re-activation below writes the status first, so the later
  // check in setOrderStatus saw no change and let every jump through
  if (full.order.status !== status) {
    const refused = await (await import("@/lib/order-status-rules")).checkStatusChange(orderId, status, { from: full.order.status, by: staff.userId, via: "admin" });
    if (refused) return { ok: false, message: refused };
  }
  // Hark's Admin list 4: "Needs staff attention" becomes Confirmed only after the whole order is checked again, locked
  if (full.order.status === "NEEDS_ATTENTION" && (status === "CONFIRMED" || status === "DELIVERED")) {
    const { confirmAttentionOrder } = await import("@/lib/late-payment");
    if (!(await confirmAttentionOrder(orderId))) return { ok: false, message: "Some items on this order are no longer free for its dates. Change the items or the date first, or cancel and refund." };
    if (status === "CONFIRMED") {
      await (await import("@/lib/status-history")).explainStatus(orderId, "CONFIRMED", why || "Confirmed by staff after checking the items are free again", staff.userId);
      await db.insert(schema.auditLog).values({ userId: staff.userId, action: "order.status", entityType: "order", entityId: String(orderId), before: { status: full.order.status }, after: { status, reason: why || null } });
      revalidatePath("/admin", "layout");
      return { ok: true, message: "Status updated" };
    }
  }
  const wasOccupying =
    OCCUPYING.includes(full.order.status) &&
    !(["HOLD", "PENDING_PAYMENT", "ON_HOLD"].includes(full.order.status) && full.order.holdExpiresAt && full.order.holdExpiresAt < new Date());
  if (!wasOccupying && OCCUPYING.includes(status)) {
    // Re-activating an order: make sure the items are still free. Code audit M2 (Nov 24, 2026): the order's own
    // pickup day, and the check and the change in one locked step (the items and their shared groups locked in id
    // order, like a phone booking), so two staff can never both re-book the last unit.
    const ids = [...new Set(full.items.map((i) => i.productId))].sort((x, y) => x - y);
    // Deep check 06:00 M8: the order is checked as ONE (recheckOrderLines), so two lines sharing a unit (maze group,
    // laser gun pools, the same item twice) can never both pass when only one is free; a misfit undoes everything.
    let problem: string | null = null;
    // Deep check 11-28 R4 (see below): read before the locked step, never inside it
    const holdMinutes = status === "HOLD" || status === "PENDING_PAYMENT" ? await linkHoldMinutes("admin") : 0;
    const hold = status === "CONFIRMED" || status === "DELIVERED" ? { holdExpiresAt: null } : holdMinutes ? { holdExpiresAt: minutesFromNow(holdMinutes) } : {};
    try {
      await db.transaction(async (tx) => {
        // Main's audit (Dec 3, 2026): the order row first, then the stock, the same order Edit Order locks them in, so the
        // two at the same moment on one order wait for each other instead of deadlocking
        await tx.execute(sql`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`);
        await lockStock(tx, ids); // K2 (deep check 06:00 M48): items, groups and laser pools, one id-ordered step
        // Deep check 11-28 R4: back to Hold or Payment pending gets a live hold (the Admin link hold, 25 minutes by
        // default), so the order counts while it is checked and afterwards; the old expired hold counted for nothing
        await tx.update(schema.orders).set({ status, updatedAt: new Date(), ...hold }).where(eq(schema.orders.id, orderId));
        const out = await recheckOrderLines(tx as never, full.order);
        if (out.length) throw new NoLongerFree(`${out.map((l) => full.items.find((i) => i.productId === l.productId)?.name ?? "An item").join(", ")} ${out.length === 1 ? "is" : "are"} no longer available for ${dualDate(full.order.eventDate)}.`);
      });
    } catch (e) {
      if (!(e instanceof NoLongerFree)) throw e;
      problem = e.message;
    }
    if (problem) return { ok: false, message: problem };
  }
  // Deep check Nov 29 S49: a staff hold changed to Payment pending keeps being a staff hold (it ends as Hold expired at its
  // own time, as a payment link sent from the hold does), never Cancelled by the ended-hold job
  const keepsStaffHold = full.order.status === "ON_HOLD" && status === "PENDING_PAYMENT";
  // Deep check 03:00 T25 (Nov 29, 2026): Hold or Payment pending always has a live end. A Confirmed (or Needs attention)
  // order moved to Payment pending kept no hold end, so it held its items for good and the ended-hold job never freed it.
  const needsHoldEnd = (status === "HOLD" || status === "PENDING_PAYMENT") && wasOccupying && !(full.order.holdExpiresAt && full.order.holdExpiresAt > new Date());
  const extra = status === "CONFIRMED" || status === "DELIVERED" ? { holdExpiresAt: null } : keepsStaffHold ? { linkHoldKind: "staff_hold" as const } : needsHoldEnd ? { holdExpiresAt: minutesFromNow(await linkHoldMinutes("admin")) } : {};
  const set = await setOrderStatus(orderId, status, extra, { reason: why || "Changed by staff in Admin", userId: staff.userId });
  if (!set.ok) return set;
  // Deep check Nov 30 17:58 D22: one delivery charge per booking sits on its first day; a booking day cancelled here
  // moves it: the booking's days still waiting with nothing paid are priced again together (in date order), so the
  // new first day carries it (the other days' link charged no delivery at all)
  // Deep check Nov 30 21:00 E1: and back the other way, a cancelled day put back moves the charge to it again (the
  // later day kept its charge, so the booking was charged delivery twice)
  if (full.order.paymentGroupId && (status === "CANCELLED") !== (full.order.status === "CANCELLED")) {
    const { repriceGroupWaiting } = await import("@/lib/order-pricing");
    await repriceGroupWaiting([orderId]);
  }
  // Deep check 0600 M57: an order brought back straight to Delivered gets its units too (Confirmed already does)
  if (status === "DELIVERED" && !wasOccupying) await (await import("@/lib/units")).assignUnits(orderId, { quiet: true });
  await db.insert(schema.auditLog).values({ userId: staff.userId, action: "order.status", entityType: "order", entityId: String(orderId), before: { status: full.order.status }, after: { status, reason: why || null } });
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Status updated" };
}

/** Code audit M6: the ways staff can record a payment by hand (the list on the order page) */
// Zelle added (Abraham, Nov 30, 2026, 10:35 PM ET: "Record (cash, check, Zelle, Other)")
// Website-First p7 (Dec 3, 2026): "bank" only when the Admin switch offlineBankTransferOn is On (recordAs refuses it otherwise)
const RECORD_METHODS = ["cash", "check", "zelle", "sola", "bank", "other"] as const;

export async function recordPaymentAction(orderId: number, amount: string, method: string, solaRef?: string, reference?: string, opts: { receipt?: boolean } = {}): Promise<ActionResult> {
  const staff = await requireAdmin();
  // deep check AD-04 (b): "Record cash, check and other payments" records anything but a card (Sola) payment
  const perms = await import("@/lib/staff-perms");
  const charge = await perms.can(staff, "action:charge");
  if (!charge && !(await perms.can(staff, "action:recordPayments"))) return { ok: false, message: "Only the Owner, or someone the Owner allowed (Staff > Roles: Money and charges), can record a payment." };
  if (!isDbId(orderId)) return { ok: false, message: "Order not found" }; // S36: a crafted id never reaches the database
  const cents = parseMoneyToCents(amount);
  if (!cents) return { ok: false, message: "Enter an amount" };
  // Item 59 (Abraham, Dec 2, 2026): the methods on General settings > Payment Methods; the Owner's own methods are
  // recorded as "other" with their name (nothing set = today's five)
  const { parseMethods, recordAs } = await import("@/lib/payment-methods");
  const settings = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const off = await import("@/lib/offline-payments");
  const as = recordAs(method, parseMethods(settings.paymentMethodList), { bank: off.bankTransferOn(settings) });
  if (!as || !RECORD_METHODS.includes(as.method as (typeof RECORD_METHODS)[number])) return { ok: false, message: "Choose how it was paid from the list." };
  const methodName = as.method === method ? null : as.name;
  method = as.method;
  if (!charge && method === "sola") return { ok: false, message: "Only the Owner, or someone the Owner allowed (Staff > Roles: Money and charges), can record a card payment." };
  // U5 (05:58 deep check, Nov 29, 2026): a card payment recorded by hand had no Sola reference, so Sola's own notice for
  // the same charge was counted again. Card (Sola) now needs the Sola reference number (the transaction's "Ref #" in
  // Sola), so the notice is recognised as the same payment.
  const ref = (solaRef ?? "").replace(/\s/g, "");
  if (method === "sola" && !/^\d{1,20}$/.test(ref)) return { ok: false, message: "Enter the Sola reference number (the Ref # of the transaction in Sola, digits only), so Sola's own notice for this payment is not counted again." };
  // Website-First p7 (Admin switch offlineReferenceRequired, "never" = today): the check number, transfer reference or
  // receipt number, saved on the payment in the books (check number box) and shown in the order's payment list
  const offRef = method === "sola" ? "" : off.cleanReference(reference);
  if (!offRef && off.referenceNeeded(settings, method)) return { ok: false, message: off.REFERENCE_MISSING };
  // Admin switch offlineAwaitingReview (Off = today): a payment recorded by hand by anyone but the Owner waits for the
  // Owner's review. Only a mark in the activity log: the payment and the order's status are exactly as without it.
  const review = off.needsReview(settings, staff.role, method);
  // Deep check 0600 M54 (Nov 27, 2026): a double click counted the cash twice. The order is locked while a payment of
  // the same amount and way recorded by hand in the last 15 seconds is looked for; the first click claims it.
  const claimed = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`);
    const recent = await tx.execute(sql`SELECT 1 FROM audit_log WHERE action = 'order.payment_claim' AND entity_type = 'order' AND entity_id = ${String(orderId)} AND after->>'cents' = ${String(cents)} AND after->>'method' = ${method} AND created_at > now() - interval '15 seconds' LIMIT 1`);
    if (recent.rows.length) return false;
    await tx.insert(schema.auditLog).values({ userId: staff.userId, action: "order.payment_claim", entityType: "order", entityId: String(orderId), after: { cents: String(cents), method } });
    return true;
  });
  if (!claimed) return { ok: false, message: "This payment was just recorded (the button was pressed twice). If there really was a second payment of the same amount, wait 15 seconds and record it again." };
  const r = await markPaid(orderId, cents, method, method === "sola" ? ref : null, { book: { userId: staff.userId ?? null, ...(offRef ? { checkNo: offRef } : {}) } }); // B-45: who recorded it
  // Code audit M6: every payment recorded by hand is in the audit log (who, how much, how); confirmed only when paid in full
  if (r) await db.insert(schema.auditLog).values({ userId: staff.userId, action: "order.payment_recorded", entityType: "order", entityId: String(orderId), after: { cents, method, status: r.status, ...(method === "sola" ? { solaRef: ref } : {}), ...(methodName ? { methodName } : {}), ...(offRef ? { reference: offRef } : {}), ...(review ? { awaitingReview: true, by: staff.name } : {}) } });
  // Payments A84 (offlineReceiptOn, Off = as today): an email receipt for a hand payment, only with approved words;
  // never blocks or undoes the payment
  // (a split payment passes receipt: false and sends one receipt for all its parts)
  if (r && method !== "sola" && opts?.receipt !== false) {
    const { sendOfflineReceipt } = await import("@/lib/payments-parked");
    await sendOfflineReceipt(settings, orderId, cents, methodName ?? ({ cash: "Cash", check: "Check", zelle: "Zelle", bank: "Bank transfer" } as Record<string, string>)[method] ?? "Other", staff.userId ?? null);
  }
  revalidatePath("/admin", "layout");
  return r ? { ok: true, message: "Payment recorded" } : { ok: false, message: "Order not found" };
}

/** Website-First p5 (Dec 3, 2026): the Owner's Mark Checked on an offline payment waiting for review (logged). */
export async function markOfflineCheckedAction(orderId: number, recordedId: number): Promise<ActionResult> {
  const staff = await requireAdmin();
  if (!isDbId(orderId) || !isDbId(recordedId)) return { ok: false, message: "Order not found" };
  const r = await (await import("@/lib/offline-payments")).markOfflineChecked(orderId, recordedId, { userId: staff.userId, name: staff.name, role: staff.role });
  revalidatePath("/admin", "layout");
  return r;
}

export async function sendPayLinkAction(orderId: number): Promise<ActionResult> {
  if (!isDbId(orderId)) return { ok: false, message: "Order not found" }; // deep check Nov 30 03:00 Z24: a crafted id never reaches the database
  const session = await requireAdmin();
  // WF-4 (PREVIEW_WRITE_GUARD "on", off by default): no payment link from the preview site
  {
    const g = await import("@/lib/preview-write-guard");
    if (g.previewRefuses(`sendPayLink #${orderId}`)) return { ok: false, message: g.PREVIEW_WRITE_MESSAGE };
  }
  // Hark's Admin list 7 (Nov 26, 2026): no payment link for a cancelled order
  const [st] = await db.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (st?.status === "CANCELLED") return { ok: false, message: "This order is cancelled, so no payment link can be sent. Book it again first if the customer still wants it." };
  if (!(await ensurePriced(orderId))) return { ok: false, message: (await pricingProblem(orderId)) ?? "This order could not be priced." };
  const full = await getOrderWithItems(orderId);
  if (!full) return { ok: false, message: "Order not found" };
  const phone = full.order.textPhone || full.customer?.phone; // the order's text number (Nov 25, 2026)
  if (!phone) return { ok: false, message: "This customer has no phone number" };
  const due = balanceDueCents(full.order); // decision 88: a refund added back to the balance is owed again
  if (due <= 0) return { ok: false, message: "Nothing left to pay" };
  // Deep check 09:00 P26: the payment page takes payment only for an order waiting for payment; a link for a confirmed
  // ("Pay on delivery") or Needs attention order would show the customer "This order is not waiting for payment"
  // (an order on hold becomes waiting for payment just below; an ended hold gets its own message)
  // Add items (Abraham, Nov 30, 2026, 10:35 PM ET): items added to a booked order that was already paid leave a balance
  // due; a link for that difference moves it to waiting for payment with no end time (as any partly paid booking, deep
  // check V43: it keeps its items), so the payment page takes the difference and paying it confirms the order again
  if (full.order.status === "CONFIRMED" && full.order.paidCents > 0) {
    await setOrderStatus(orderId, "PENDING_PAYMENT", { holdExpiresAt: null }, { reason: "Payment link sent for the balance due (items added)", userId: session.userId ?? null });
    full.order.status = "PENDING_PAYMENT";
    full.order.holdExpiresAt = null;
  }
  if (full.order.status !== "PENDING_PAYMENT" && full.order.status !== "ON_HOLD" && full.order.status !== "HOLD_EXPIRED") return { ok: false, message: "No link sent. The payment page only takes payment for an order waiting for payment, and this order is not. Record the payment when it comes in (Record payment)." };
  const link = payPageLink(orderId); // review-and-pay page: Terms box, then Sola
  // Staff hold (Nov 26, 2026): an order on hold becomes a payment-link order that keeps the hold's time (the later of
  // the hold's end and the usual link time); if it is not paid by then it shows Hold expired, never Cancelled
  if (full.order.status === "HOLD_EXPIRED") return { ok: false, message: "The hold on this order has ended. Put it on hold again (or book it) before sending a payment link." };
  if (full.order.status === "ON_HOLD") {
    const { activeHold } = await import("@/lib/staff-hold");
    if (!activeHold(full.order)) return { ok: false, message: "The hold on this order has ended. Put it on hold again (or book it) before sending a payment link." };
    const linkEnd = minutesFromNow(await linkHoldMinutes("admin"));
    const end = full.order.holdExpiresAt! > linkEnd ? full.order.holdExpiresAt! : linkEnd;
    await setOrderStatus(orderId, "PENDING_PAYMENT", { holdExpiresAt: end, linkHoldKind: "staff_hold" }, { reason: "Payment link sent from a staff hold", userId: session.userId ?? null });
  }
  if (full.order.status === "PENDING_PAYMENT") {
    // Deep check 09:00 P24: a hold that already ran out is held again only when the whole order is still free (locked
    // check, as a late payment); someone booked an item meanwhile: no link (it would confirm a double booking)
    if (full.order.holdExpiresAt && full.order.holdExpiresAt < new Date()) {
      const { claimIfStillFree } = await import("@/lib/late-payment");
      if (!(await claimIfStillFree(orderId))) return { ok: false, message: "No link sent. The hold on this order ran out and some of its items were booked by someone else meanwhile. Change the items or the date first." };
    }
    // Deep check Nov 29 S47: a link sent again from a staff hold keeps the hold's own end (the later of it and the usual
    // 25 minutes) and stays a staff-hold link, so a days-long hold is never cut to 25 minutes and still ends as Hold expired
    const linkEnd = minutesFromNow(await linkHoldMinutes("admin")); /* Abraham, Nov 25, 2026, 12:13: Admin links hold 25, like New booking */
    const fromStaffHold = full.order.linkHoldKind === "staff_hold" && full.order.holdExpiresAt && full.order.holdExpiresAt > linkEnd;
    // Add items (Nov 30, 10:35 PM ET), as Charge card now (deep check V43): a booking already partly paid keeps its items
    // with no end time, never a link hold that runs out and lets them go
    if (full.order.paidCents > 0) await setOrderStatus(orderId, "PENDING_PAYMENT", { holdExpiresAt: null });
    else await setOrderStatus(orderId, "PENDING_PAYMENT", fromStaffHold ? { holdExpiresAt: full.order.holdExpiresAt!, linkHoldKind: "staff_hold" } : { holdExpiresAt: linkEnd, linkHoldKind: "admin" });
  }
  // Deep check Nov 29 08:58 D15: a booking over several days (one payment group) is paid on one page for every day: each
  // other waiting day's hold is renewed the same way (an ended one only when still free), and the text gives the whole
  // amount the page will charge (it gave this day's only)
  let dueAll = due;
  if (full.order.paymentGroupId) {
    const { getPaymentGroup } = await import("@/lib/orders");
    const g0 = await getPaymentGroup(orderId);
    const [me] = await db.select({ holdExpiresAt: schema.orders.holdExpiresAt, linkHoldKind: schema.orders.linkHoldKind }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
    for (const d of g0?.orders ?? []) {
      if (d.order.id === orderId || d.order.status !== "PENDING_PAYMENT") continue;
      if (d.order.holdExpiresAt && d.order.holdExpiresAt < new Date()) {
        const { claimIfStillFree } = await import("@/lib/late-payment");
        if (!(await claimIfStillFree(d.order.id))) return { ok: false, message: "No link sent. The hold on this order ran out and some of its items were booked by someone else meanwhile. Change the items or the date first." };
      }
      if (me?.holdExpiresAt) await db.update(schema.orders).set({ holdExpiresAt: me.holdExpiresAt, linkHoldKind: me.linkHoldKind }).where(eq(schema.orders.id, d.order.id));
    }
    const g = await getPaymentGroup(orderId);
    if (g && g.due > 0) dueAll = g.due;
  }
  const r = await sendOrderText({
    phone,
    email: full.customer?.email,
    subject: `${BUSINESS_NAME} order #${orderNumber(orderId)} payment link`,
    // New plan item 33 (Dec 2, 2026): the Owner's words (Settings > Wording, Payment link texts), today's words to start
    body: await (async () => {
      const { loadWords, word } = await import("@/lib/customer-words");
      await loadWords();
      const dateOf = await (await import("@/lib/message-dates")).dateFor("staff_pay_link");
      return word("paylinktext.orderPage", { number: orderNumber(orderId), date: dateOf(full.order.eventDate), amount: (dueAll / 100).toFixed(2), link });
    })(),
    orderId,
    customerId: full.customer?.id,
    userId: session.userId ?? null,
    event: "staff_payment_link",
  });
  // O26 audit sweep (Dec 4, 2026): who sent the payment link, for which order and how (no link or message text kept)
  await db.insert(schema.auditLog).values({ userId: session.userId ?? null, action: "order.pay_link_sent", entityType: "order", entityId: String(orderId), after: { texted: Boolean(r.texted), emailed: Boolean(r.emailed), dueCents: dueAll } }).catch(() => undefined);
  revalidatePath("/admin", "layout");
  if (r.texted) return { ok: true, message: "Payment link texted" };
  if (r.emailed) return { ok: true, message: r.message };
  return { ok: false, message: r.message };
}

export async function updateDetailsAction(orderId: number, form: FormData): Promise<ActionResult> {
  if (!isDbId(orderId)) return { ok: false, message: "Order not found" }; // deep check Nov 30 03:00 Z24: a crafted id never reaches the database
  const staff = await requireAdmin();
  const [before] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!before) return { ok: false, message: "Not saved. Order not found." };
  const deliveryAddress = String(form.get("deliveryAddress") || "").trim() || null;
  // Deep check 0600 M23 (Nov 27, 2026): the notes box was saved back as it was when the page opened, erasing notes the
  // system added since (for example "refund it"). Untouched: the notes stay as they are now. Changed by staff while the
  // system also added a note: the staff text is kept and the system's addition is put back after it.
  // Re-check Nov 28: browsers send line breaks as CRLF while the database keeps LF; compared the same way, or every save
  // of notes with a line break added the old notes again
  const lf = (t: string) => t.replace(/\r\n?/g, "\n");
  const typed = lf(String(form.get("notes") ?? ""));
  const opened = form.has("notesBefore") ? lf(String(form.get("notesBefore") ?? "")) : null;
  const nowNotes = lf(before.notes ?? "");
  let notes: string | null;
  if (opened === null) notes = typed || null; // an old open page without the field: as before
  else if (typed === opened) notes = before.notes;
  else if (nowNotes === opened) notes = typed || null;
  else {
    // Admin bug 3 (Dec 1, 2026): when the notes changed in another way than an addition at the end (text put before
    // them, or a line changed), all of the current notes were added after the staff text, so each save duplicated
    // them. Only what is really new is added now, and never a line the staff text already has.
    let added: string;
    if (nowNotes.startsWith(opened)) added = nowNotes.slice(opened.length).trim();
    else if (opened.trim() && nowNotes.includes(opened)) added = nowNotes.replace(opened, "\n").trim();
    else {
      const have = new Set([...opened.split("\n"), ...typed.split("\n")].map((l) => l.trim()).filter(Boolean));
      added = nowNotes.split("\n").map((l) => l.trim()).filter((l) => l && !have.has(l)).join("\n");
    }
    if (added && typed.includes(added)) added = "";
    notes = [typed.trim(), added].filter(Boolean).join("\n") || null;
  }
  const moved = (before.deliveryAddress ?? null) !== deliveryAddress;
  // Audit H2 (Nov 24, 2026): a new address on an order nothing has been paid on is priced again (zone, delivery, tax,
  // total), so the next payment link charges the new amount. Paid or finished orders keep their price.
  const reprice = moved && before.paidCents === 0 && !["CANCELLED", "DELIVERED", "PICKED_UP"].includes(before.status);
  await db
    .update(schema.orders)
    .set({
      deliveryAddress,
      notes,
      ...(reprice ? { totalCents: null, deliveryFeeCents: 0, taxCents: 0, deliveryZone: null } : {}),
      updatedAt: new Date(),
    })
    .where(eq(schema.orders.id, orderId));
  let problem: string | null = null;
  if (reprice && !(await ensurePriced(orderId))) problem = (await pricingProblem(orderId)) ?? "This order could not be priced.";
  const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  const pick = (o: typeof before) => ({ deliveryAddress: o.deliveryAddress, notes: o.notes, deliveryZone: o.deliveryZone, deliveryFeeCents: o.deliveryFeeCents, taxCents: o.taxCents, totalCents: o.totalCents });
  await db.insert(schema.auditLog).values({ userId: staff.userId ?? null, action: "order.details", entityType: "order", entityId: String(orderId), before: pick(before), after: pick(after) });
  revalidatePath("/admin", "layout");
  if (problem) return { ok: false, message: `Saved, but no payment link can be sent: ${problem}` };
  if (moved && !reprice && before.paidCents > 0) return { ok: true, message: "Saved. Payment was already taken, so the price did not change." };
  return { ok: true, message: "Saved" };
}


/**
 * Staff hold (Abraham, Nov 26, 2026, 11:19 PM): put an order on hold for a custom time, change its end (extend or
 * shorten), or release it early. Owner and Secretary. The end is a length (minutes, hours or days) or an exact date and
 * time in Eastern time.
 */
export async function putOnHoldAction(orderId: number, form: FormData): Promise<ActionResult> {
  if (!isDbId(orderId)) return { ok: false, message: "Order not found" }; // deep check Nov 30 03:00 Z24: a crafted id never reaches the database
  const staff = await requireAdmin();
  const { HoldError, holdEndFrom, putOnHold } = await import("@/lib/staff-hold");
  let end: Date;
  try {
    end = await holdEndFrom({ amount: String(form.get("amount") ?? ""), unit: String(form.get("unit") ?? ""), date: String(form.get("date") ?? ""), time: String(form.get("time") ?? "") });
  } catch (e) {
    if (e instanceof HoldError) return { ok: false, message: e.message };
    throw e;
  }
  const r = await putOnHold(orderId, end, staff.userId ?? null);
  revalidatePath("/admin", "layout");
  return r;
}

export async function releaseHoldAction(orderId: number): Promise<ActionResult> {
  if (!isDbId(orderId)) return { ok: false, message: "Order not found" }; // deep check Nov 30 03:00 Z24: a crafted id never reaches the database
  const staff = await requireAdmin();
  const { releaseHold } = await import("@/lib/staff-hold");
  const r = await releaseHold(orderId, staff.userId ?? null);
  revalidatePath("/admin", "layout");
  return r;
}

export type CardResult = ActionResult & { cardUrl?: string; cardCents?: number };

/**
 * Charge card now (Nov 29, 2026, 2:18 PM): staff type the customer's card on Sola's secure card page for this order,
 * opened in a new tab the same way New booking's card payment does it (no card number ever reaches our server). Owner
 * and Secretary (Delivery is sent to its own screen). The amount is the balance due, or less for a partial payment;
 * never more than due and never $0. The same checks as Send payment link, except that a confirmed (pay on delivery),
 * delivered or Needs attention order with a balance due can be charged too. Sola's notice then records the payment
 * (Card (Sola)) once, with the usual paid text; a partial payment leaves the rest due.
 */
export async function chargeCardNowAction(orderId: number, amount: string, billing?: import("@/lib/billing-address").BillingInput | null, confirmAmount?: string | null): Promise<CardResult> {
  if (!isDbId(orderId)) return { ok: false, message: "Order not found" }; // deep check Nov 30 03:00 Z24: a crafted id never reaches the database
  const session = await requireAdmin();
  if (!(await (await import("@/lib/staff-perms")).can(session, "action:charge"))) return { ok: false, message: "Only the Owner, or someone the Owner allowed (Staff > Roles: Money and charges), can charge a card." };
  // Payments decision Y42 alternatives (both Off to start = today): "Owner only" and "any amount" (Owner only, typed twice)
  const alt = await import("@/lib/money-alternatives");
  const altSettings = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  if (!alt.chargeCardNowRoleOk(altSettings, session.role)) return { ok: false, message: "Only the Owner can use Charge Card Now (Admin setting: Charge Card Now: Owner Only)." };
  const anyAmount = alt.chargeAnyAmountAllowed(altSettings, session.role);
  // Shabbes and Yom Tov: the same rule as the card page in New booking
  {
    const { bookingLock } = await import("@/lib/jewish-calendar");
    const { getSettings } = await import("@/lib/settings");
    const lock = bookingLock((await import("@/lib/clock")).calendarNow(), await getSettings());
    if (lock.locked) return { ok: false, message: `Not charged. Card payments are closed on ${lock.reason}. They open again after ${lock.reason}.` };
  }
  const sola = await import("@/lib/sola");
  if (!sola.onlinePaymentReady()) return { ok: false, message: `${sola.PAYMENT_UNAVAILABLE.replace("Please call us.", "")}Card payments need SOLA_PAYMENTSITE_NAME in Vercel.`.trim() };
  const [st] = await db.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!st) return { ok: false, message: "Order not found" };
  if (st.status === "CANCELLED") return { ok: false, message: "This order is cancelled, so no card can be charged. Book it again first if the customer still wants it." };
  if (!(await ensurePriced(orderId))) return { ok: false, message: (await pricingProblem(orderId)) ?? "This order could not be priced." };
  const full = await getOrderWithItems(orderId);
  if (!full) return { ok: false, message: "Order not found" };
  const due = balanceDueCents(full.order); // decision 88: a refund added back to the balance is owed again
  if (due <= 0 && !anyAmount) return { ok: false, message: "Nothing left to pay" };
  const cents = parseMoneyToCents(String(amount ?? ""));
  if (cents === null || cents <= 0) return { ok: false, message: "Enter an amount more than $0.00." };
  const amountOk = alt.chargeAmountCheck({ cents, due, anyAmount, confirm: confirmAmount, parse: parseMoneyToCents });
  if (!amountOk.ok) return { ok: false, message: amountOk.message };
  const s = full.order.status;
  if (s === "HOLD") return { ok: false, message: "This order is still being booked (a phone or website cart). Wait until it is booked, then charge the card." };
  if (s === "HOLD_EXPIRED") return { ok: false, message: "The hold on this order has ended. Put it on hold again (or book it) before charging the card." };
  // The card's billing address (Abraham, Nov 29, 2026, 8:43 PM): the delivery or home address when its box is checked,
  // else the address staff typed; the card page opens only with one. Checked before anything changes on the order
  // (14:58 deep check V48: a missing address left a staff hold moved to waiting for payment with no card page)
  const bill = (await import("@/lib/billing-address")).resolveBilling(billing, full.order.deliveryAddress, full.customer?.address ?? null);
  if ("problem" in bill) return { ok: false, message: bill.problem };
  if (s === "ON_HOLD") {
    const { activeHold } = await import("@/lib/staff-hold");
    if (!activeHold(full.order)) return { ok: false, message: "The hold on this order has ended. Put it on hold again (or book it) before charging the card." };
    const linkEnd = minutesFromNow(await linkHoldMinutes("admin"));
    const end = full.order.holdExpiresAt! > linkEnd ? full.order.holdExpiresAt! : linkEnd;
    await setOrderStatus(orderId, "PENDING_PAYMENT", { holdExpiresAt: end, linkHoldKind: "staff_hold" }, { reason: "Card charged by staff from a staff hold", userId: session.userId ?? null });
  }
  // Deep check V43: a booking already partly paid keeps its units with no end time (never a link hold that runs out)
  if (s === "PENDING_PAYMENT" && full.order.paidCents > 0) {
    if (full.order.holdExpiresAt) await setOrderStatus(orderId, "PENDING_PAYMENT", { holdExpiresAt: null });
  } else if (s === "PENDING_PAYMENT") {
    // a hold that already ran out is held again only when the whole order is still free (as Send payment link)
    if (full.order.holdExpiresAt && full.order.holdExpiresAt < new Date()) {
      const { claimIfStillFree } = await import("@/lib/late-payment");
      if (!(await claimIfStillFree(orderId))) return { ok: false, message: "Not charged. The hold on this order ran out and some of its items were booked by someone else meanwhile. Change the items or the date first." };
    }
    const linkEnd = minutesFromNow(await linkHoldMinutes("admin"));
    const fromStaffHold = full.order.linkHoldKind === "staff_hold" && full.order.holdExpiresAt && full.order.holdExpiresAt > linkEnd;
    await setOrderStatus(orderId, "PENDING_PAYMENT", fromStaffHold ? { holdExpiresAt: full.order.holdExpiresAt!, linkHoldKind: "staff_hold" } : { holdExpiresAt: linkEnd, linkHoldKind: "admin" });
  }
  // CONFIRMED (pay on delivery), DELIVERED, PICKED_UP and NEEDS_ATTENTION keep their status; the payment is added to it
  const { prefillFor } = await import("@/lib/pay-prefill");
  const link = sola.paymentLink({ orderId, amountCents: cents, prefill: prefillFor(full, [full], `#${orderNumber(orderId)}`), billing: bill.fields });
  if (!link) return { ok: false, message: "Card page not available: SOLA_PAYMENTSITE_NAME is missing in Vercel." };
  const at = new Date().toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  await db.insert(schema.auditLog).values({ userId: session.userId ?? null, action: "order.staff_card_started", entityType: "order", entityId: String(orderId), after: { cents, due, partial: cents < due, at: `${at} ET`, role: session.role, billingChoice: bill.choice, billing: bill.fields, ...(amountOk.over ? { overDue: true } : {}) } });
  if (amountOk.over) await db.insert(schema.auditLog).values({ userId: session.userId ?? null, action: "order.staff_card_any_amount", entityType: "order", entityId: String(orderId), after: { cents, due, overCents: cents - Math.max(0, due), confirmed: true, role: session.role, at: `${at} ET` } });
  revalidatePath("/admin", "layout");
  return { ok: true, message: `Open the secure card page and enter the card ($${(cents / 100).toFixed(2)}). The order shows Paid as soon as Sola approves it.`, cardUrl: link, cardCents: cents };
}

/**
 * While a card page is open (New booking's card payment, Charge card now): is the order paid yet? Asks Sola's own report
 * too (Abraham, Nov 29, 2026, 7:12 PM: approved card sales never showed Paid), so the screen shows Paid as soon as Sola
 * approves it, even when Sola's notice never comes.
 */
export async function cardPaymentStatusAction(orderId: number): Promise<{ paid: boolean; paidCents: number; dueCents: number; status: string }> {
  await requireAdmin();
  if (!isDbId(orderId)) return { paid: false, paidCents: 0, dueCents: 0, status: "" }; // deep check Nov 30 W: a crafted id
  const read = async () => (await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1))[0];
  let o = await read();
  if (!o) return { paid: false, paidCents: 0, dueCents: 0, status: "" };
  const before = o.paidCents;
  await (await import("@/lib/sola-confirm")).confirmFromSolaQuick(orderId, "card page open").catch(() => null);
  o = (await read()) ?? o;
  const due = balanceDueCents(o);
  if (o.paidCents !== before) revalidatePath("/admin", "layout");
  return { paid: o.paidCents > before || due <= 0, paidCents: o.paidCents, dueCents: Math.max(0, due), status: o.status };
}

/* Tax exempt on a saved order (Abraham, Nov 26, 2026, 9:56 PM; Nov 29, 5:32 and 5:37 PM). Owner and Secretary. */
export async function setTaxExemptAction(orderId: number, on: boolean, exemptNumber: string): Promise<ActionResult> {
  const staff = await requireAdmin();
  if (!isDbId(orderId)) return { ok: false, message: "Order not found" }; // deep check Nov 30 W: a crafted id
  const { setTaxExempt, taxExemptRefusal, normalizeExemptNumber } = await import("@/lib/tax-exempt");
  const no = await taxExemptRefusal(staff, Boolean(on), normalizeExemptNumber(exemptNumber));
  if (no) return { ok: false, message: `Not saved. ${no}` };
  const r = await setTaxExempt(orderId, Boolean(on), exemptNumber, staff.userId ?? null);
  revalidatePath("/admin", "layout");
  return r;
}

export async function uploadExemptFileAction(form: FormData): Promise<ActionResult> {
  const staff = await requireAdmin();
  const orderId = Number(form.get("orderId"));
  const file = form.get("file");
  if (!isDbId(orderId)) return { ok: false, message: "Order not found" }; // deep check Nov 30 W: 1e11 was a database error
  if (!(file instanceof File) || !file.size) return { ok: false, message: "Choose the certificate file first (PDF or photo)." };
  const { attachExemptFile } = await import("@/lib/tax-exempt");
  const r = await attachExemptFile(orderId, { name: file.name, type: file.type, bytes: Buffer.from(await file.arrayBuffer()) }, staff.userId ?? null);
  revalidatePath("/admin", "layout");
  return r;
}

export async function sendCertificateFormAction(orderId: number): Promise<ActionResult> {
  if (!isDbId(orderId)) return { ok: false, message: "Order not found" }; // deep check Nov 30 03:00 Z24: a crafted id never reaches the database
  const staff = await requireAdmin();
  const { sendCertificateForm } = await import("@/lib/tax-exempt");
  const r = await sendCertificateForm(orderId, staff.userId ?? null, "button");
  revalidatePath("/admin", "layout");
  return { ok: r.ok, message: r.message };
}


/** "Delivery info" (decision 13 part 4, Nov 30, 2026, 10:44 PM ET): any office staff member; logged who and when. */
export async function saveDeliveryInfoAction(orderId: number, text: string): Promise<ActionResult> {
  if (!isDbId(orderId)) return { ok: false, message: "Order not found" }; // deep check Nov 30 03:00 Z24: a crafted id never reaches the database
  const staff = await requireAdmin();
  const { saveDeliveryInfo } = await import("@/lib/delivery-info");
  const r = await saveDeliveryInfo(Number(orderId), String(text ?? ""), { userId: staff.userId ?? null, name: (staff as { name?: string | null }).name ?? null });
  revalidatePath("/admin", "layout");
  return r;
}

/**
 * Correct (Q57, Abraham, Dec 1, 2026, 10:32 PM ET): Owner only. Fixes the amount recorded as paid on the order, with a
 * required reason; the old amount, who, when and why are kept. Never charges or refunds a card.
 */
export async function correctPaymentAction(orderId: number, amount: string, reason: string, shownPaidCents?: number): Promise<ActionResult> {
  const staff = await requireAdmin();
  if (!(await (await import("@/lib/staff-perms")).can(staff, "action:correctPayment"))) return { ok: false, message: "Only the Owner can correct a payment amount." };
  if (!isDbId(orderId)) return { ok: false, message: "Order not found" };
  const t = String(amount ?? "").replace(/[$,\s]/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(t)) return { ok: false, message: "Enter the right amount paid, like 22.47 (0 is allowed)." };
  const cents = Math.round(Number(t) * 100);
  const { correctPaidAmount } = await import("@/lib/payment-correct");
  // Payments audit (Dec 3, 2026): only while the amount paid is still the one shown on the page (a payment that came in
  // since the page was opened is never wiped off by the correction)
  const shown = Number.isInteger(shownPaidCents) && Number(shownPaidCents) >= 0 ? Number(shownPaidCents) : undefined;
  const r = await correctPaidAmount(orderId, cents, reason, { userId: staff.userId, name: staff.name || "Owner" }, shown);
  if (r.ok) revalidatePath("/admin", "layout");
  return r;
}

/** Books deep check BK-02: tell the customer of a changed delivery time (no message by default; draft words until approved). */
export async function notifyChangedTimeAction(orderId: number, form: FormData): Promise<ActionResult & { words?: string }> {
  if (!isDbId(orderId)) return { ok: false, message: "Order not found" };
  const staff = await requireAdmin();
  const { notifyChangedTime } = await import("@/lib/changed-time-notice");
  const r = await notifyChangedTime(orderId, String(form.get("time") ?? ""), String(form.get("mode") ?? "none"), staff.userId ?? null);
  revalidatePath(`/admin/orders/${orderId}`);
  return { ok: r.done !== "blocked", message: r.message, words: r.words };
}
