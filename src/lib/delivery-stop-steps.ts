import { isDbId } from "@/lib/db-id";
import { db, schema } from "@/lib/db";
import { getOrderWithItems } from "@/lib/orders";
import { onDeliveries, toDeliver } from "@/lib/delivery-stops";
import { isMyStop } from "@/lib/drivers";
import { recordStage, type Stage } from "@/lib/delivery-stages";
import type { Role } from "@/lib/db/schema";

/*
 * The Deliveries screen's stop steps (Delivered, Picked up, Out for delivery, Out for pickup, Problem and the WF-8-7
 * extra steps), with every check they had. Moved here unchanged from src/app/admin/deliveries/actions.ts (new plan
 * WF-8, Dec 3, 2026) so the staff contract /api/v1/staff uses the very same logic. Not a server action file: the
 * signed-in staff member is always worked out by the caller (requireStaff on Deliveries, the staff key on /api/v1),
 * never taken from a browser.
 */
export type DeliveryResult = { ok: boolean; message: string };
export type DeliveryStaff = { userId: number | null; role: Role; name: string };

/** Delivered (delivery stop) or Picked up (pickup stop). Audited. */
export async function markStopDone(staff: DeliveryStaff, orderId: number, stop: "delivery" | "pickup"): Promise<DeliveryResult> {
  if (!isDbId(orderId)) return { ok: false, message: "Order not found." }; // deep check 0600 M56
  const full = await getOrderWithItems(orderId);
  if (!full) return { ok: false, message: "Order not found." };
  // A Delivery login acts only on its own assigned stops (Abraham, Nov 12, 2026)
  if (staff.role === "delivery" && !isMyStop(full.order, stop, staff.userId)) return { ok: false, message: "This stop isn't assigned to you." };
  // Tax exempt (Abraham, Nov 26, 2026, 9:57 PM): not delivered until the certificate file is attached
  if (stop === "delivery") {
    const block = (await import("@/lib/tax-exempt")).deliveryBlock(full.order);
    if (block) return { ok: false, message: block };
  }
  // Settings plan step 5: when the Owner's switch "photo required" is on, a stop needs its photo before Delivered / Picked up
  // deep check addendum: the settings as they apply to this order (its customer, items and categories), on Admin
  const dst = (await (await import("@/lib/setting-options")).settingsForOrder(orderId, "admin")) as unknown as Record<string, unknown>;
  const need = dst.deliveryPhotoRequired;
  // AD-09 (Dec 3, 2026): which stops need the photo: both (default, as today), the delivery only or the pickup only
  const photoStop = dst.deliveryPhotoStops === "delivery" ? stop === "delivery" : dst.deliveryPhotoStops === "pickup" ? stop === "pickup" : true;
  // AD-09 (d): only the drivers listed (names as on the Staff page, comma separated) need it; empty = everyone, as today
  const onlyFor = String(dst.deliveryPhotoDrivers ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  const photoPerson = !onlyFor.length || onlyFor.includes(String(staff.name ?? "").trim().toLowerCase()) || (staff.userId !== null && onlyFor.includes(String(staff.userId)));
  // Deep check A-19: the customer's signature before Delivered, when the Owner set it to required (words approved)
  // delivery idea #3 (signatureAtPickup, Off): the same before Picked Up, under the pickup words
  {
    const block = await (await import("@/lib/delivery-signature")).signatureBlock(orderId, dst, stop);
    if (block) return { ok: false, message: block };
  }
  if ((need === true || String(need) === "true") && photoStop && photoPerson) {
    const { and: andP, eq: eqP } = await import("drizzle-orm");
    // delivery idea #2 (deliveryPhotoRequiredKind, "any" = today): "typed" needs a Setup photo at a delivery and a
    // Condition or Damage photo at a pickup (only while Photo Types is on; otherwise any photo, as today)
    const typed = dst.deliveryPhotoRequiredKind === "typed" && dst.photoTypesOn === true;
    const kinds = stop === "delivery" ? ["setup"] : ["condition", "damage"];
    const { inArray: inP } = await import("drizzle-orm");
    const [photo] = await db.select({ id: schema.deliveryPhotos.id }).from(schema.deliveryPhotos).where(andP(eqP(schema.deliveryPhotos.orderId, orderId), eqP(schema.deliveryPhotos.stop, stop), typed ? inP(schema.deliveryPhotos.photoType, kinds) : undefined)).limit(1);
    if (!photo) return { ok: false, message: typed ? `Add a ${stop === "delivery" ? "Setup" : "Condition or Damage"} photo of this ${stop} first (Add photo, choose the type). It is needed before it is marked ${stop === "delivery" ? "delivered" : "picked up"}.` : `Add a photo of this ${stop} first (Add photo). A photo is needed before it is marked ${stop === "delivery" ? "delivered" : "picked up"}.` };
  }
  const from = full.order.status;
  const ok = stop === "delivery" ? toDeliver(full.order) : from === "DELIVERED"; // deep audit Dec 1: or partly paid, waiting for the rest
  if (!ok) return { ok: false, message: stop === "delivery" ? "Only confirmed (paid) orders can be marked delivered." : "Mark it delivered first." };
  // Deep check A-16 (Dec 3, 2026): the Owner's choice "Drivers may mark Delivered while a balance is due" (yes = today).
  // No: a stop with money still owed says to collect it first (the Owner can still mark it).
  if (stop === "delivery" && staff.role !== "owner" && dst.deliveryBalanceDueOk === "no") {
    const due = (await import("@/lib/balance-due")).balanceDueCents(full.order);
    if (due > 0) return { ok: false, message: `Collect $${(due / 100).toFixed(2)} first. This order still has a balance due, so it can be marked delivered once it is paid (or by the Owner).` };
  }
  const to = stop === "delivery" ? "DELIVERED" : "PICKED_UP";
  // Deep check 0600 M55 (Nov 27, 2026): not a stop more than a day ahead (the evening before is fine), and a double
  // click records it once (the status changes only if it is still what it was)
  const { todayISO, addDays } = await import("@/lib/dates");
  const day = stop === "delivery" ? full.order.eventDate : full.order.pickupDate;
  // AD-08 (Dec 3, 2026): how many days before the stop it can be marked done, from Admin (1 = the day before, as today;
  // 0 = the same day only)
  // AD-08 (c): 999 = any time
  const ahead = Number.isInteger(Number(dst.deliveryMarkDaysAhead)) ? Math.min(999, Math.max(0, Number(dst.deliveryMarkDaysAhead))) : 1;
  if (ahead < 999 && day > addDays(todayISO(), ahead)) return { ok: false, message: `This ${stop} is for ${day}. It can be marked ${stop === "delivery" ? "delivered" : "picked up"} ${ahead === 0 ? "on that day" : ahead === 1 ? "from the day before" : `from ${ahead} days before`}.` };
  // New plan WF-17 (orderStatusRulesOn, Off = today): checked like every other status change
  const refused = await (await import("@/lib/order-status-rules")).checkStatusChange(orderId, to, { from, by: staff.userId ?? null, via: "admin" });
  if (refused) return { ok: false, message: refused };
  const { and, eq } = await import("drizzle-orm");
  const [changed] = await db.update(schema.orders).set({ status: to, updatedAt: new Date() }).where(and(eq(schema.orders.id, orderId), eq(schema.orders.status, from))).returning({ id: schema.orders.id });
  if (!changed) return { ok: false, message: `Already marked ${stop === "delivery" ? "delivered" : "picked up"}.` };
  await recordStage(orderId, stop, stop === "delivery" ? "delivered" : "picked_up", staff.userId, null, staff.name);
  // deep check A-15 (Dec 3, 2026): a partly paid order delivered now holds its units like a confirmed one
  if (to === "DELIVERED") await (await import("@/lib/units")).assignUnits(orderId, { quiet: true }).catch((e) => console.error("[units on delivery]", e));
  await db.insert(schema.auditLog).values({ userId: staff.userId, action: `delivery.${to.toLowerCase()}`, entityType: "order", entityId: String(orderId), before: { status: from }, after: { status: to } });
  return { ok: true, message: to === "DELIVERED" ? "Marked delivered." : "Marked picked up." };
}

/** Out for delivery, Out for pickup, or Problem reported (with a note; the office is emailed). Audited. */
export async function setStopStage(staff: DeliveryStaff, orderId: number, stop: "delivery" | "pickup", stage: Stage, note?: string): Promise<DeliveryResult> {
  if (!isDbId(orderId)) return { ok: false, message: "Order not found." }; // deep check 0600 M56
  const full = await getOrderWithItems(orderId);
  if (!full) return { ok: false, message: "Order not found." };
  if (staff.role === "delivery" && !isMyStop(full.order, stop, staff.userId)) return { ok: false, message: "This stop isn't assigned to you." };
  if (stage === "delivered" || stage === "picked_up") return markStopDone(staff, orderId, stop);
  // New plan WF-8-7: the extra driver steps, only while the Owner's switch is on; a record only, the status stays
  {
    const { isExtraStage, EXTRA_STAGES, STAGE_LABEL } = await import("@/lib/delivery-stages");
    if (isExtraStage(stage)) {
      const on = ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).moreDriverStagesOn === true;
      if (!on || !EXTRA_STAGES[stop].includes(stage)) return { ok: false, message: "That step isn't used for this stop." };
      const st = full.order.status;
      const afterPickup = stage === "returned" || stage === "inspected";
      const fits = afterPickup ? st === "PICKED_UP" : stop === "delivery" ? toDeliver(full.order) : st === "DELIVERED";
      if (!fits) return { ok: false, message: afterPickup ? "Mark it picked up first." : stop === "delivery" ? "Only confirmed (paid) orders can be marked for delivery." : "Mark it delivered first." };
      const { todayISO, addDays } = await import("@/lib/dates");
      const day = stop === "delivery" ? full.order.eventDate : full.order.pickupDate;
      if (day > addDays(todayISO(), 1)) return { ok: false, message: `This ${stop} is for ${day}. It can be marked from the day before.` };
      try {
        await recordStage(orderId, stop, stage, staff.userId, note, staff.name, true);
      } catch (e) {
        return { ok: false, message: (e as Error).message };
      }
      await db.insert(schema.auditLog).values({ userId: staff.userId, action: `delivery.${stage}`, entityType: "order", entityId: String(orderId), after: { stop, stage } });
      await (await import("@/lib/customer-words")).loadWords().catch(() => null);
      return { ok: true, message: `${STAGE_LABEL[stage]}.` };
    }
  }
  // item 44 (Dec 2, 2026): a stage the Owner turned off in Settings > Statuses is not used
  const { statusOn } = await import("@/lib/status-lists");
  if (!statusOn("stage", stage, (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>)) return { ok: false, message: "This stage is turned off in Settings, Statuses." };
  // Tax exempt: it cannot go out for delivery until the certificate file is attached (a number alone is not enough)
  if (stage === "out_for_delivery") {
    const block = (await import("@/lib/tax-exempt")).deliveryBlock(full.order);
    if (block) return { ok: false, message: block };
  }
  // Extra check H3 (Nov 27, 2026): a stage only fits the order's state: out for delivery while confirmed, out for
  // pickup once delivered, a problem on a confirmed, delivered or picked-up order (never a cancelled or unpaid one);
  // and, like Delivered (M55), never for a stop more than a day ahead
  const st = full.order.status;
  const fits = stage === "out_for_delivery" ? toDeliver(full.order) : stage === "out_for_pickup" ? st === "DELIVERED" : onDeliveries(full.order);
  if (!fits) return { ok: false, message: stage === "out_for_pickup" ? "Mark it delivered first." : stage === "problem" ? "This order isn't confirmed, so there is no stop to report on." : "Only confirmed (paid) orders can be marked out for delivery." };
  if (stage !== "problem") {
    const { todayISO, addDays } = await import("@/lib/dates");
    const day = stop === "delivery" ? full.order.eventDate : full.order.pickupDate;
    if (day > addDays(todayISO(), 1)) return { ok: false, message: `This ${stop} is for ${day}. It can be marked from the day before.` };
  }
  // delivery idea #4 (problemPhotoRequired, Off): a problem report needs a photo of the stop first
  if (stage === "problem") {
    const block = await (await import("@/lib/problem-photos")).problemPhotoBlock(orderId, stop, (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
    if (block) return { ok: false, message: block };
  }
  try {
    await recordStage(orderId, stop, stage, staff.userId, note, staff.name);
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  await db.insert(schema.auditLog).values({ userId: staff.userId, action: `delivery.${stage}`, entityType: "order", entityId: String(orderId), after: { stop, stage, note: note ?? null } });
  // A46 (empty = today): the Owner's approved on-the-way template goes once by itself; a failure never stops the stage
  if (stage === "out_for_delivery") {
    await (await import("@/lib/on-the-way-text")).sendOnTheWayText(full.order, full.customer?.phone).catch((e) => console.error("on-the-way text", e));
  }
  return { ok: true, message: stage === "problem" ? "Problem reported. The office was told." : stage === "out_for_delivery" ? "Out for delivery." : "Out for pickup." };
}

/**
 * Main proof ED-14 (Driver App p2 §6: "undo/correction with reason"): take back a Delivered or Picked Up marked by
 * mistake, one step only (Delivered back to Confirmed, Picked Up back to Delivered), with a reason. The same stop rules
 * (a Delivery login only on its own stops), the order status rules (WF-17) and the double-click guard as marking it.
 * Kept in the Activity log with the reason; the stop's history keeps the first mark. Owner switch stopUndoOn, Off to
 * start = refused (today). Never charges, refunds or sends anything.
 */
export async function undoStopDone(staff: DeliveryStaff, orderId: number, stop: "delivery" | "pickup", reasonRaw: string): Promise<DeliveryResult> {
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  if (s.stopUndoOn !== true && s.stopUndoOn !== "true") return { ok: false, message: "Taking back a stop is off. The Owner turns it on in Settings." };
  if (!isDbId(orderId)) return { ok: false, message: "Order not found." };
  const reason = String(reasonRaw ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!reason) return { ok: false, message: "Write the reason (for example: marked the wrong stop)." };
  const full = await getOrderWithItems(orderId);
  if (!full) return { ok: false, message: "Order not found." };
  if (staff.role === "delivery" && !isMyStop(full.order, stop, staff.userId)) return { ok: false, message: "This stop isn't assigned to you." };
  const from = full.order.status;
  const need = stop === "delivery" ? "DELIVERED" : "PICKED_UP";
  if (from !== need) return { ok: false, message: stop === "delivery" ? "This stop is not marked delivered." : "This stop is not marked picked up." };
  const to = stop === "delivery" ? "CONFIRMED" : "DELIVERED";
  const refused = await (await import("@/lib/order-status-rules")).checkStatusChange(orderId, to, { from, by: staff.userId ?? null, via: "admin" });
  if (refused) return { ok: false, message: refused };
  const { and, eq } = await import("drizzle-orm");
  const [changed] = await db.update(schema.orders).set({ status: to, updatedAt: new Date() }).where(and(eq(schema.orders.id, orderId), eq(schema.orders.status, from))).returning({ id: schema.orders.id });
  if (!changed) return { ok: false, message: "Already taken back." };
  await db.insert(schema.auditLog).values({ userId: staff.userId, action: `delivery.undo_${stop === "delivery" ? "delivered" : "picked_up"}`, entityType: "order", entityId: String(orderId), before: { status: from }, after: { status: to, reason } });
  return { ok: true, message: stop === "delivery" ? "Taken back: the order is Confirmed again." : "Taken back: the order is Delivered again." };
}
