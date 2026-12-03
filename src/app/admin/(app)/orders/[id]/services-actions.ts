"use server";

import { isDbId } from "@/lib/db-id";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { addService, removeService, ServiceError, updateService, type ServiceInput } from "@/lib/order-services";

/** Owner and Secretary (requireAdmin keeps Delivery out): add, change or remove a custom-amount service on an order. */
export type ServiceResult = {
  ok: boolean;
  message: string;
  /** a removed service left money above the new total: never refunded by itself, the refund question is shown */
  refundCents?: number;
  refundQuestion?: string;
  refundQuestionCents?: number;
};

const fromForm = (f: FormData): ServiceInput => ({
  name: String(f.get("name") ?? ""),
  amount: String(f.get("amount") ?? ""),
  note: String(f.get("note") ?? ""),
  showNoteOnReceipt: f.get("showNoteOnReceipt") === "on",
  taxable: f.get("taxable") === "on",
});

/**
 * Deep check A-04 (Dec 3, 2026): typing a service amount on an order is setting a price. With the Owner's switch
 * customServicePricesTick on, it needs the Change Prices tick (Staff > Roles); off (default) = as today, any office staff.
 * Picking a service from the Services list at its set price is never blocked.
 */
async function amountRefusal(s: { userId: number | null; role: "owner" | "secretary" | "delivery" }, orderId?: number): Promise<string | null> {
  if (s.role === "owner") return null;
  const so = await import("@/lib/setting-options");
  const st = (Number.isInteger(orderId) && Number(orderId) > 0 ? await so.settingsForOrder(Number(orderId), "admin") : await so.settingsFor({ channel: "admin" })) as unknown as Record<string, unknown>;
  if (!(st.customServicePricesTick === true || st.customServicePricesTick === "true")) return null;
  return (await import("@/lib/staff-perms")).actionRefusal(s, "action:prices");
}

async function run(orderId: number, by: number | null, fn: () => Promise<unknown>, done: string): Promise<ServiceResult> {
  // New plan WF-12 (orderFieldHistoryOn, Off = nothing): the service's own log keeps the service; the total is added here
  const fieldTrack = await (await import("@/lib/order-field-history")).trackOrderFields(orderId, { by, via: "admin" });
  try {
    await fn();
    await fieldTrack?.done();
  } catch (e) {
    if (e instanceof ServiceError) return { ok: false, message: e.message };
    console.error("order service", e);
    return { ok: false, message: "Not saved. Something went wrong; please try again." };
  }
  revalidatePath("/admin", "layout");
  return { ok: true, message: done };
}

export async function addServiceAction(orderId: number, form: FormData): Promise<ServiceResult> {
  if (!isDbId(orderId)) return { ok: false, message: "Order not found." }; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const s = await requireAdmin();
  const noPrices = await amountRefusal(s, orderId);
  if (noPrices) return { ok: false, message: noPrices };
  return run(orderId, s.userId ?? null, () => addService(orderId, fromForm(form), s.userId ?? null), "Service added. The total and sales tax are updated.");
}

export async function updateServiceAction(orderId: number, serviceId: number, form: FormData): Promise<ServiceResult> {
  if (!isDbId(serviceId)) return { ok: false, message: "Service not found on this order." }; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const s = await requireAdmin();
  const noPrices = await amountRefusal(s, orderId);
  if (noPrices) return { ok: false, message: noPrices };
  return run(orderId, s.userId ?? null, () => updateService(orderId, serviceId, fromForm(form), s.userId ?? null), "Service saved. The total and sales tax are updated.");
}

export async function removeServiceAction(orderId: number, serviceId: number): Promise<ServiceResult> {
  if (!isDbId(serviceId)) return { ok: false, message: "Service not found on this order." }; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const s = await requireAdmin();
  const noPrices = await amountRefusal(s, orderId);
  if (noPrices) return { ok: false, message: noPrices };
  const r = await run(orderId, s.userId ?? null, () => removeService(orderId, serviceId, s.userId ?? null), "Service removed. The total and sales tax are updated.");
  if (!r.ok) return r;
  return { ...r, ...(await refundAsk(orderId)) };
}

/** Money kept above the order's total after a service came off: the refund question (Abraham's words), never a refund. */
async function refundAsk(orderId: number): Promise<Pick<ServiceResult, "refundCents" | "refundQuestion" | "refundQuestionCents">> {
  const { db, schema } = await import("@/lib/db");
  const { eq } = await import("drizzle-orm");
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return {};
  const { editMoney } = await import("@/lib/edit-order");
  const { refundCents } = editMoney(o);
  if (refundCents <= 0) return {};
  const { cardRefundTarget, refundQuestion } = await import("@/lib/refunds");
  const target = await cardRefundTarget(o).catch(() => null);
  if (!target || target.leftCents <= 0) return { refundCents };
  const cents = Math.min(refundCents, target.leftCents);
  return { refundCents, refundQuestion: refundQuestion(cents, o.cardLast4), refundQuestionCents: cents };
}

/**
 * Add Service from the Services list (Abraham, Nov 30, 2026, 10:37 / 10:38 PM ET): the service's name, price and tax
 * choice are copied onto this order; the total and tax go up and the difference shows as Balance due.
 */
export async function addCatalogServiceAction(orderId: number, catalogId: number): Promise<ServiceResult> {
  const s = await requireAdmin();
  const { db, schema } = await import("@/lib/db");
  const { eq } = await import("drizzle-orm");
  const [c] = Number.isInteger(catalogId) ? await db.select().from(schema.serviceCatalog).where(eq(schema.serviceCatalog.id, catalogId)).limit(1) : [];
  if (!c || !c.active) return { ok: false, message: "That service is not on the Services list (or is turned off)." };
  // An "Additional item price" (Abraham, Dec 1, 2026, 3:49 PM ET, Setup "$90 for first and $35 for additional"): the
  // first item at the price, each additional item of this order at that price
  // and outside Kiryas Joel the first item's "Outside KJ extra" (Abraham, Dec 1, 2026, 3:53 PM ET), by the delivery check
  const { orderAddress, orderItemCount, setupInKj, setupPriceFor, withSetupOptions } = await import("@/lib/setup-addon");
  const st = (await (await import("@/lib/setting-options")).settingsForOrder(orderId, "admin")) as never; // AD-01: temporary or flat Setup price (and the Owner's option rules for this order)
  const cents = setupPriceFor(withSetupOptions({ name: c.name, priceCents: c.priceCents, additionalCents: c.additionalPriceCents && c.additionalPriceCents > 0 ? c.additionalPriceCents : null, outsideKjExtraCents: c.outsideKjExtraCents && c.outsideKjExtraCents > 0 ? c.outsideKjExtraCents : null }, st), await orderItemCount(orderId), c.outsideKjExtraCents ? await setupInKj(await orderAddress(orderId)) : true);
  return run(orderId, s.userId ?? null, () => addService(orderId, { name: c.name, amount: (cents / 100).toFixed(2), taxable: c.taxable }, s.userId ?? null), `${c.name} added. The total and sales tax are updated.`);
}

/** Payments item 51 (Dec 2, 2026): a fee from Settings, Added Fees, marked "Added by Staff on an Order", added to this
 *  order as a service with its name, amount and taxed choice. Owner and Secretary, as any service. */
export async function addFeeServiceAction(orderId: number, feeId: string): Promise<ServiceResult> {
  if (!isDbId(orderId)) return { ok: false, message: "Order not found." };
  const s = await requireAdmin();
  const { getSettings } = await import("@/lib/settings");
  const { parseFees, staffFees } = await import("@/lib/fees-tax");
  const set = (await getSettings()) as unknown as Record<string, unknown>;
  // Main proof 3 (damageWaiverOptional, Off = never listed): the optional damage waiver, added when the customer says yes
  if (String(feeId ?? "") === "damage-waiver") {
    const w = await (await import("@/lib/rule-types/damage-waiver")).waiverOfferFor(orderId);
    if (!w) return { ok: false, message: "The damage waiver is not offered on this order." };
    if (await alreadyHasService(orderId, w.name)) return { ok: false, message: `${w.name} is already on this order.` };
    return run(orderId, s.userId ?? null, () => addService(orderId, { name: w.name, amount: (w.amountCents / 100).toFixed(2), taxable: w.taxed }, s.userId ?? null), `${w.name} added. The total and sales tax are updated.`);
  }
  // Pricing audit PA-23 (c): with "off" the automatic fees are added by hand too ("waiting" = today: staff fees only)
  const f = staffFees(parseFees(set.addedFees), String(set.addedFeesAutomatic)).find((x) => x.id === String(feeId ?? ""));
  if (!f) return { ok: false, message: "That fee is not on the Added Fees list for staff (or is turned off)." };
  // PA-23 (b): the Owner's switch (off = today) adds each fee only once per order
  if (set.feeAddOncePerOrder === true && (await alreadyHasService(orderId, f.name))) return { ok: false, message: `${f.name} is already on this order.` };
  return run(orderId, s.userId ?? null, () => addService(orderId, { name: f.name, amount: (f.amountCents / 100).toFixed(2), taxable: f.taxed }, s.userId ?? null), `${f.name} added. The total and sales tax are updated.`);
}

/** PA-23 (b): is a service of this name already on the order (any line, paid or not)? */
async function alreadyHasService(orderId: number, name: string): Promise<boolean> {
  const { db, schema } = await import("@/lib/db");
  const { and, eq } = await import("drizzle-orm");
  const rows = await db.select({ id: schema.orderServices.id }).from(schema.orderServices).where(and(eq(schema.orderServices.orderId, orderId), eq(schema.orderServices.name, name))).limit(1);
  return rows.length > 0;
}
