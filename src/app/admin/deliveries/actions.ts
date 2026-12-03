"use server";

import { isDbId } from "@/lib/db-id";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getOrderWithItems, orderNumber } from "@/lib/orders";
import { sendOrderText } from "@/lib/notify";
import { BUSINESS_NAME } from "@/lib/config";
import { DELIVERY_TEMPLATES, type TemplateKey } from "@/lib/delivery-templates";
import { deliveryTextBody } from "@/lib/delivery-text-words";
import { NOT_CURRENT_STOP, isCurrentStop, isCurrentStopFor, onDeliveries, toDeliver } from "@/lib/delivery-stops";
import { hasAnyStop, isMyStop } from "@/lib/drivers";
import { recordStage, type Stage } from "@/lib/delivery-stages";

export type DeliveryResult = { ok: boolean; message: string };

/** Delivery, Owner and Secretary. Template texts only: the body always comes from the approved list, never the browser. */
export async function sendTemplateAction(orderId: number, key: TemplateKey | string, actionId?: string): Promise<DeliveryResult> {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  {
    // new plan EA-13 (driverActionIdsOn, Off): the same button press sent twice is done once
    const AI = await import("@/lib/driver-action-ids");
    const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
    if (AI.driverActionIdsOn(st) && AI.validActionId(actionId)) return AI.onceOnly(st, actionId, staff.userId ?? null, orderId, `text:${String(key)}`, () => sendTemplateAction(orderId, key));
  }
  // Deep check Nov 29 S37 + S36: only a key of the approved list itself (never "constructor" and the like), and a real id
  // New plan item 33 (Dec 2, 2026): or one of the Owner's own driver texts (approved words only); a text turned off on
  // Messages and triggers > Templates is not sent
  const { builtinDriverOn, customDriverText } = await import("@/lib/message-templates");
  const builtin = typeof key === "string" && Object.hasOwn(DELIVERY_TEMPLATES, key) ? DELIVERY_TEMPLATES[key as TemplateKey] : undefined;
  const custom = !builtin && typeof key === "string" && key.startsWith("custom.") ? await customDriverText(key) : null;
  const t = builtin && (await builtinDriverOn(key as TemplateKey)) ? builtin : custom;
  if (!t) return { ok: false, message: "Choose an approved message." };
  if (!isDbId(orderId)) return { ok: false, message: "No customer phone on this order." };
  const full = await getOrderWithItems(orderId);
  const textTo = full ? full.order.textPhone || full.customer?.phone : null; // the order's text number (Nov 25, 2026)
  if (!full?.customer || !textTo) return { ok: false, message: "No customer phone on this order." };
  // Delivery staff (Abraham U): only for an order that is one of their current stops (delivery or pickup today,
  // or yesterday's late stop), and only to that order's own phone number (taken from the order, never the browser).
  if (staff.role === "delivery" && (!isCurrentStop(full.order) || !hasAnyStop(full.order, staff.userId))) return { ok: false, message: "You can only text the customer of one of your own stops today." };
  // The stop's newest photo goes with the template as a picture text (Abraham, Nov 16, 2026); a link only Twilio uses
  const { desc, eq } = await import("drizzle-orm");
  const { deliveryPhotoLink } = await import("@/lib/signed-link");
  const [photo] = await db.select({ id: schema.deliveryPhotos.id }).from(schema.deliveryPhotos).where(eq(schema.deliveryPhotos.orderId, orderId)).orderBy(desc(schema.deliveryPhotos.createdAt)).limit(1);
  const r = await sendOrderText({
    phone: textTo,
    email: full.customer.email,
    subject: `${BUSINESS_NAME} order #${orderNumber(orderId)}`,
    body: custom ? custom.text : await deliveryTextBody(key as TemplateKey), // the Owner's words (Settings > Wording, Delivery texts to customers)
    mediaUrls: photo ? [deliveryPhotoLink(photo.id)] : [],
    orderId,
    customerId: full.customer.id,
    userId: staff.userId,
    event: custom ? "delivery_custom" : `delivery_${key}`,
  });
  return { ok: r.texted || r.emailed, message: r.texted ? `Sent: ${t.label}${photo ? " (with the photo)" : ""}` : r.message };
}

/** Delivered (delivery stop) or Picked up (pickup stop). Audited. */
export async function markDoneAction(orderId: number, stop: "delivery" | "pickup", actionId?: string): Promise<DeliveryResult> {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  if (!isDbId(orderId)) return { ok: false, message: "Order not found." }; // deep check 0600 M56
  {
    // new plan EA-13 (driverActionIdsOn, Off): the same button press sent twice is done once
    const AI = await import("@/lib/driver-action-ids");
    const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
    if (AI.driverActionIdsOn(st) && AI.validActionId(actionId)) return AI.onceOnly(st, actionId, staff.userId ?? null, orderId, `done:${stop}`, () => markDoneAction(orderId, stop));
  }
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
  if (stop === "delivery") {
    const block = await (await import("@/lib/delivery-signature")).signatureBlock(orderId, dst);
    if (block) return { ok: false, message: block };
  }
  if ((need === true || String(need) === "true") && photoStop && photoPerson) {
    const { and: andP, eq: eqP } = await import("drizzle-orm");
    const [photo] = await db.select({ id: schema.deliveryPhotos.id }).from(schema.deliveryPhotos).where(andP(eqP(schema.deliveryPhotos.orderId, orderId), eqP(schema.deliveryPhotos.stop, stop))).limit(1);
    if (!photo) return { ok: false, message: `Add a photo of this ${stop} first (Add photo). A photo is needed before it is marked ${stop === "delivery" ? "delivered" : "picked up"}.` };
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
  revalidatePath("/admin/deliveries");
  return { ok: true, message: to === "DELIVERED" ? "Marked delivered." : "Marked picked up." };
}

/** A photo of the stop (Abraham, Nov 15, 2026), saved privately in Cloudflare R2. Same who-can rules as Delivered. */
export async function uploadPhotoAction(form: FormData): Promise<DeliveryResult> {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  const orderId = Number(form.get("orderId"));
  const stop = form.get("stop") === "pickup" ? "pickup" : "delivery";
  const file = form.get("photo") as Blob | null;
  if (!orderId || !file) return { ok: false, message: "Choose a photo first." };
  if (!isDbId(orderId)) return { ok: false, message: "Order not found." }; // deep check 0600 M56
  const actionId = form.get("actionId");
  if (actionId !== null) {
    form.delete("actionId");
    {
      // new plan EA-13 (driverActionIdsOn, Off): the same button press sent twice is done once
      const AI = await import("@/lib/driver-action-ids");
      const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
      if (AI.driverActionIdsOn(st) && AI.validActionId(actionId)) return AI.onceOnly(st, actionId, staff.userId ?? null, orderId, `photo:${stop}`, () => uploadPhotoAction(form));
    }
  }
  const full = await getOrderWithItems(orderId);
  if (!full) return { ok: false, message: "Order not found." };
  if (staff.role === "delivery" && !isMyStop(full.order, stop, staff.userId)) return { ok: false, message: "This stop isn't assigned to you." };
  if (staff.role === "delivery" && !isCurrentStopFor(full.order, stop)) return { ok: false, message: NOT_CURRENT_STOP }; // Extra check HD3
  try {
    const { saveDeliveryPhoto, photoTypeOf } = await import("@/lib/delivery-photos");
    // new plan CR-12-9 (photoTypesOn, Off): the photo's type, only while the switch is on
    const typesOn = ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).photoTypesOn === true;
    const photoType = typesOn ? photoTypeOf(form.get("photoType")) : null;
    const p = await saveDeliveryPhoto(orderId, stop, new Uint8Array(await file.arrayBuffer()), { userId: staff.userId, name: staff.name }, photoType);
    await db.insert(schema.auditLog).values({ userId: staff.userId, action: "delivery.photo_added", entityType: "order", entityId: String(orderId), after: { stop, photoId: p.id, sizeBytes: p.sizeBytes, ...(photoType ? { photoType } : {}) } });
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  revalidatePath("/admin/deliveries");
  return { ok: true, message: "Photo saved." };
}

/** Out for delivery, Out for pickup, or Problem reported (with a note; the office is emailed). Audited. */
export async function stageAction(orderId: number, stop: "delivery" | "pickup", stage: Stage, note?: string, actionId?: string, problemKind?: string): Promise<DeliveryResult> {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  if (!isDbId(orderId)) return { ok: false, message: "Order not found." }; // deep check 0600 M56
  {
    // new plan EA-13 (driverActionIdsOn, Off): the same button press sent twice is done once
    const AI = await import("@/lib/driver-action-ids");
    const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
    if (AI.driverActionIdsOn(st) && AI.validActionId(actionId)) return AI.onceOnly(st, actionId, staff.userId ?? null, orderId, `stage:${stop}:${String(stage)}`, () => stageAction(orderId, stop, stage, note, undefined, problemKind));
  }
  const full = await getOrderWithItems(orderId);
  if (!full) return { ok: false, message: "Order not found." };
  if (staff.role === "delivery" && !isMyStop(full.order, stop, staff.userId)) return { ok: false, message: "This stop isn't assigned to you." };
  if (stage === "delivered" || stage === "picked_up") return markDoneAction(orderId, stop);
  // new plan CR-2-9 + EA-12 (problemTypesOn, Off): the kind of problem goes at the start of the note
  if (stage === "problem" && problemKind !== undefined) {
    const PK = await import("@/lib/problem-kinds");
    const kind = PK.problemKindOf(problemKind);
    if (kind && PK.problemTypesOn((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>) && (note ?? "").trim()) note = PK.withKind(kind, (note ?? "").trim());
  }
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
      revalidatePath("/admin/deliveries");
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
  try {
    await recordStage(orderId, stop, stage, staff.userId, note, staff.name);
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  await db.insert(schema.auditLog).values({ userId: staff.userId, action: `delivery.${stage}`, entityType: "order", entityId: String(orderId), after: { stop, stage, note: note ?? null } });
  revalidatePath("/admin/deliveries");
  return { ok: true, message: stage === "problem" ? "Problem reported. The office was told." : stage === "out_for_delivery" ? "Out for delivery." : "Out for pickup." };
}

/** Deep check A-19: the customer's signature on a delivery stop (only when the Owner turned it on and approved the words). */
export async function signatureAction(form: FormData): Promise<DeliveryResult> {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  const orderId = Number(form.get("orderId"));
  if (!isDbId(orderId)) return { ok: false, message: "Order not found." };
  const full = await getOrderWithItems(orderId);
  if (!full) return { ok: false, message: "Order not found." };
  if (staff.role === "delivery" && !isMyStop(full.order, "delivery", staff.userId)) return { ok: false, message: "This stop isn't assigned to you." };
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const sig = await import("@/lib/delivery-signature");
  const words = sig.signatureWords(st);
  if (sig.signatureMode(st) === "off" || !words) return { ok: false, message: "Signatures are off (or their words are not approved yet)." };
  const file = form.get("signature") as Blob | null;
  if (!file) return { ok: false, message: "Ask the customer to sign in the box." };
  try {
    await sig.saveSignature(orderId, String(form.get("name") ?? ""), new Uint8Array(await file.arrayBuffer()), words, { userId: staff.userId, name: staff.name ?? null });
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  revalidatePath("/admin/deliveries");
  return { ok: true, message: "Signature saved." };
}

// New plan WF-8-5 (Dec 3, 2026): Up and Down on a stop (Owner and Secretary, while stopOrderOn is on). Saved in the
// setting deliveryStopOrder, so the change is in the settings history with who and when.
export async function moveStopAction(form: FormData) {
  const me = await requireStaff(["owner", "secretary"]);
  const { getSettings, saveSetting } = await import("@/lib/settings");
  const so = await import("@/lib/stop-order");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const day = String(form.get("day") ?? "");
  if (!so.stopOrderOn(st) || !(await import("@/lib/dates")).isValidISO(day)) return;
  const shown = String(form.get("shown") ?? "").split(",").filter(Boolean).slice(0, 200);
  const dir = form.get("dir") === "up" ? "up" : "down";
  const text = so.moveStop(st.deliveryStopOrder, day, shown, String(form.get("key") ?? ""), dir, (await import("@/lib/dates")).todayISO());
  await saveSetting("deliveryStopOrder" as never, text as never, me.userId ?? null, "Moved a stop on Deliveries");
  revalidatePath("/admin/deliveries");
}

/**
 * Decided item A42 (Off): a driver's own message to the stop's customer, waiting for the Owner's OK. The same stop rule
 * as the template texts; nothing goes to the customer here.
 */
export async function requestFreeTextAction(orderId: number, text: string): Promise<DeliveryResult> {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  const ft = await import("@/lib/delivery-free-text");
  if (!ft.deliveryFreeTextOn((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>)) return { ok: false, message: "Choose an approved message." };
  const bad = ft.checkFreeText(text);
  if (bad) return { ok: false, message: bad };
  if (!isDbId(orderId)) return { ok: false, message: "No customer phone on this order." };
  const full = await getOrderWithItems(orderId);
  if (!full?.customer || !(full.order.textPhone || full.customer.phone)) return { ok: false, message: "No customer phone on this order." };
  if (staff.role === "delivery" && (!isCurrentStop(full.order) || !hasAnyStop(full.order, staff.userId))) return { ok: false, message: "You can only text the customer of one of your own stops today." };
  await ft.requestFreeText(orderId, text, { userId: staff.userId, name: staff.name });
  revalidatePath("/admin/deliveries");
  return { ok: true, message: "Sent to the Owner. The customer gets it once the Owner approves it." };
}

/** Decided item A42: the Owner approves (sends) or declines a driver's message. Owner only. */
export async function decideFreeTextAction(form: FormData): Promise<void> {
  const staff = await requireStaff(["owner"]);
  const id = Number(form.get("id"));
  if (!isDbId(id)) return;
  const approve = form.get("decision") === "send";
  const ft = await import("@/lib/delivery-free-text");
  const req = (await ft.waitingFreeTexts()).find((r) => r.id === id);
  if (!req) return;
  if (!approve) {
    await ft.closeFreeText(id, false, staff.userId);
    revalidatePath("/admin/deliveries");
    return;
  }
  const full = await getOrderWithItems(req.orderId);
  const textTo = full ? full.order.textPhone || full.customer?.phone : null;
  if (!full?.customer || !textTo) return;
  const r = await sendOrderText({ phone: textTo, email: full.customer.email, subject: `${BUSINESS_NAME} order #${orderNumber(req.orderId)}`, body: req.text, orderId: req.orderId, customerId: full.customer.id, userId: staff.userId, event: "delivery_free_text" });
  if (r.texted || r.emailed) await ft.closeFreeText(id, true, staff.userId, { orderId: req.orderId, texted: r.texted, emailed: r.emailed });
  revalidatePath("/admin/deliveries");
}

/**
 * New plan CR-12-7 (returnChecklistOn, Off): the pickup return checklist. Each unit is marked Returned, Damaged or
 * Missing; Damaged or Missing takes the unit out of service and alerts the Owner. Nothing is charged.
 */
export async function returnCheckAction(orderId: number, marks: Record<string, string>, note?: string, actionId?: string): Promise<DeliveryResult> {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  if (!isDbId(orderId)) return { ok: false, message: "Order not found." };
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const RC = await import("@/lib/return-checklist");
  if (!RC.returnChecklistOn(st)) return { ok: false, message: "The return checklist is turned off in Settings." };
  {
    const AI = await import("@/lib/driver-action-ids");
    if (AI.driverActionIdsOn(st) && AI.validActionId(actionId)) return AI.onceOnly(st, actionId, staff.userId ?? null, orderId, "return_check", () => returnCheckAction(orderId, marks, note));
  }
  const full = await getOrderWithItems(orderId);
  if (!full) return { ok: false, message: "Order not found." };
  if (staff.role === "delivery" && !isMyStop(full.order, "pickup", staff.userId)) return { ok: false, message: "This stop isn't assigned to you." };
  try {
    // record: saveReturnCheck writes the auditLog row "order.return_check" (and "unit.status" for each unit taken out)
    const r = await RC.saveReturnCheck(orderId, marks && typeof marks === "object" ? marks : {}, { userId: staff.userId ?? null, name: staff.name }, note);
    revalidatePath("/admin/deliveries");
    return { ok: true, message: r.outOfService.length ? `Checklist saved. Taken out of service and the Owner was told: ${r.outOfService.join("; ")}.` : "Checklist saved. Everything came back." };
  } catch (e) {
    if (e instanceof RC.ReturnCheckError) return { ok: false, message: e.message };
    throw e;
  }
}
