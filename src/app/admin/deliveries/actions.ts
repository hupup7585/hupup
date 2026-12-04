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
import { NOT_CURRENT_STOP, isCurrentStop, isCurrentStopFor } from "@/lib/delivery-stops";
import { hasAnyStop, isMyStop } from "@/lib/drivers";
import type { Stage } from "@/lib/delivery-stages";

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
  // Dec 4, 2026 (audit sweep o26): who sent which driver text to which order, and whether it went, is on the Activity log
  // (the phone number is not copied into the log; the message itself is kept by the usual text record)
  await db.insert(schema.auditLog).values({ userId: staff.userId, action: "delivery.text_sent", entityType: "order", entityId: String(orderId), after: { template: custom ? "custom" : String(key), texted: Boolean(r.texted), emailed: Boolean(r.emailed), photo: Boolean(photo) } });
  return { ok: r.texted || r.emailed, message: r.texted ? `Sent: ${t.label}${photo ? " (with the photo)" : ""}` : r.message };
}

/** Delivered (delivery stop) or Picked up (pickup stop). Audited. The steps are in src/lib/delivery-stop-steps.ts. */
export async function markDoneAction(orderId: number, stop: "delivery" | "pickup", actionId?: string): Promise<DeliveryResult> {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  if (!isDbId(orderId)) return { ok: false, message: "Order not found." }; // deep check 0600 M56 (also checked in delivery-stop-steps)
  {
    // new plan EA-13 (driverActionIdsOn, Off): the same button press sent twice is done once
    const AI = await import("@/lib/driver-action-ids");
    const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
    if (AI.driverActionIdsOn(st) && AI.validActionId(actionId)) return AI.onceOnly(st, actionId, staff.userId ?? null, orderId, `done:${stop}`, () => markDoneAction(orderId, stop));
  }
  const r = await (await import("@/lib/delivery-stop-steps")).markStopDone(staff, orderId, stop);
  if (r.ok) revalidatePath("/admin/deliveries");
  return r;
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

/** Out for delivery, Out for pickup, or Problem reported (with a note; the office is emailed). Audited. See src/lib/delivery-stop-steps.ts. */
export async function stageAction(orderId: number, stop: "delivery" | "pickup", stage: Stage, note?: string, actionId?: string, problemKind?: string): Promise<DeliveryResult> {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  if (!isDbId(orderId)) return { ok: false, message: "Order not found." }; // deep check 0600 M56 (also checked in delivery-stop-steps)
  {
    // new plan EA-13 (driverActionIdsOn, Off): the same button press sent twice is done once
    const AI = await import("@/lib/driver-action-ids");
    const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
    if (AI.driverActionIdsOn(st) && AI.validActionId(actionId)) return AI.onceOnly(st, actionId, staff.userId ?? null, orderId, `stage:${stop}:${String(stage)}`, () => stageAction(orderId, stop, stage, note, undefined, problemKind));
  }
  // new plan CR-2-9 + EA-12 (problemTypesOn, Off): the kind of problem goes at the start of the note
  if (stage === "problem" && problemKind !== undefined) {
    const PK = await import("@/lib/problem-kinds");
    const kind = PK.problemKindOf(problemKind);
    if (kind && PK.problemTypesOn((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>) && (note ?? "").trim()) note = PK.withKind(kind, (note ?? "").trim());
  }
  const r = await (await import("@/lib/delivery-stop-steps")).setStopStage(staff, orderId, stop, stage, note);
  if (r.ok) revalidatePath("/admin/deliveries");
  return r;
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
  // audit Dec 4 (Other): one decision per request (two taps at once sent the text twice)
  const claim = await ft.claimFreeText(id);
  if (!claim) return;
  const { releaseClaim } = await import("@/lib/action-claims");
  if (!approve) {
    await ft.closeFreeText(id, false, staff.userId);
    revalidatePath("/admin/deliveries");
    return;
  }
  const full = await getOrderWithItems(req.orderId);
  const textTo = full ? full.order.textPhone || full.customer?.phone : null;
  if (!full?.customer || !textTo) return void (await releaseClaim(claim));
  const r = await sendOrderText({ phone: textTo, email: full.customer.email, subject: `${BUSINESS_NAME} order #${orderNumber(req.orderId)}`, body: req.text, orderId: req.orderId, customerId: full.customer.id, userId: staff.userId, event: "delivery_free_text" });
  if (r.texted || r.emailed) await ft.closeFreeText(id, true, staff.userId, { orderId: req.orderId, texted: r.texted, emailed: r.emailed });
  else await releaseClaim(claim); // not sent: the Owner can try again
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

/** Delivery idea #5 (Dec 4, 2026; runningLateButton, empty = Off): the one-tap Running Late message on a stop. */
export async function runningLateAction(orderId: number, stop: "delivery" | "pickup", minutes: number | null): Promise<DeliveryResult> {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  if (!isDbId(orderId) || (stop !== "delivery" && stop !== "pickup")) return { ok: false, message: "Order not found." };
  const full = await getOrderWithItems(orderId);
  if (!full) return { ok: false, message: "Order not found." };
  // a driver: only their own stop, today (the same rule as the stop's other buttons)
  if (staff.role === "delivery" && !isMyStop(full.order, stop, staff.userId)) return { ok: false, message: "This stop isn't assigned to you." };
  if (staff.role === "delivery" && !isCurrentStopFor(full.order, stop)) return { ok: false, message: NOT_CURRENT_STOP };
  const m = minutes === null || minutes === undefined ? null : Number(minutes);
  const r = await (await import("@/lib/running-late")).sendRunningLate({ orderId, stop, minutes: m !== null && Number.isInteger(m) ? m : null, staff: { userId: staff.userId ?? null, role: staff.role, name: staff.name ?? null } });
  revalidatePath("/admin/deliveries");
  return r;
}

/** Delivery idea #7 (Dec 4, 2026; driverMileageMode, off = today): the person's own trip miles into the Books mileage log. */
export async function driverMileageAction(form: FormData): Promise<DeliveryResult> {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  const g = (k: string) => String(form.get(k) ?? "");
  const r = await (await import("@/lib/driver-mileage")).saveDriverMileage({ staff: { userId: staff.userId ?? null, name: staff.name ?? null }, tripDate: g("tripDate"), miles: g("miles"), start: g("start"), end: g("end"), vehicle: g("vehicle") });
  revalidatePath("/admin/deliveries");
  return r;
}

/**
 * Admin idea #4 (driverCleanMarkOn, Off): the driver marks a unit on their pickup stop Cleaned, with the item's
 * cleaning steps ticked. Saved like Record Care (unit.care_cleaned, with the driver's name and time).
 */
export async function driverCleanAction(orderId: number, unitId: number, steps: string[]): Promise<DeliveryResult> {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  if (!isDbId(orderId) || !isDbId(unitId)) return { ok: false, message: "Unit not found." };
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  if (st.driverCleanMarkOn !== true) return { ok: false, message: "The Mark Cleaned button is turned off in Settings." };
  const full = await getOrderWithItems(orderId);
  if (!full) return { ok: false, message: "Order not found." };
  if (staff.role === "delivery" && !isMyStop(full.order, "pickup", staff.userId)) return { ok: false, message: "This stop isn't assigned to you." };
  const units = await (await import("@/lib/return-checklist")).unitsOnOrder(orderId);
  if (!units.some((u) => u.unitId === unitId)) return { ok: false, message: "That unit is not on this order." };
  try {
    await (await import("@/lib/unit-care")).recordCare(unitId, "cleaned", "", staff.userId ?? null, undefined, Array.isArray(steps) ? steps.map(String).slice(0, 20) : []);
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Could not save." };
  }
  revalidatePath("/admin/deliveries");
  revalidatePath("/admin/units");
  return { ok: true, message: "Marked Cleaned." };
}
