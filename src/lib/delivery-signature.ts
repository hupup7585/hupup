import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Signature at delivery (deep check A-19, Abraham, Dec 2, 2026, 8:40 PM ET). Off by default (signatureAtDelivery).
 * On the driver's phone, on a delivery stop: the customer types their name and signs with a finger; the signature is
 * saved as the stop's picture (the same free photo storage) and as a terms record on the order (method
 * "delivery_signature", with the exact words they signed under and who collected it). The words the customer signs
 * under are customer-facing: the pad shows only once the Owner approved them (signatureWordsApproved).
 * - "optional": the pad is offered; Delivered works without it.
 * - "required": Delivered waits for the signature (only when the words are approved, so it never blocks for lack of them).
 * Off: nothing shows and nothing is blocked (as today).
 */
/*
 * Delivery idea #3 (Abraham's ideas list, Dec 4, 2026, 11:05 AM ET: "Customer signature at delivery ... all options
 * possible ... but turn off"). Already built: the delivery signature above. Added, Off: the same at pickup
 * (signatureAtPickup off / optional / required before Picked Up), under its own words (signatureWordsPickupDraft,
 * customer-facing, shown only once signatureWordsPickupApproved is on), saved as its own record (method
 * "pickup_signature"), so a delivery signature never counts for the pickup or the other way round.
 */
export type SigMode = "off" | "optional" | "required";
export type SigStop = "delivery" | "pickup";
export function signatureMode(st: Record<string, unknown>, stop: SigStop = "delivery"): SigMode {
  const v = stop === "pickup" ? st.signatureAtPickup : st.signatureAtDelivery;
  return v === "optional" || v === "required" ? v : "off";
}
export function signatureWords(st: Record<string, unknown>, stop: SigStop = "delivery"): string | null {
  const w = String((stop === "pickup" ? st.signatureWordsPickupDraft : st.signatureWordsDraft) ?? "").trim();
  return (stop === "pickup" ? st.signatureWordsPickupApproved : st.signatureWordsApproved) === true && w ? w : null;
}
export const SIGNATURE_METHOD = "delivery_signature";
export const PICKUP_SIGNATURE_METHOD = "pickup_signature";
const methodOf = (stop: SigStop) => (stop === "pickup" ? PICKUP_SIGNATURE_METHOD : SIGNATURE_METHOD);

export async function hasSignature(orderId: number, stop: SigStop = "delivery"): Promise<boolean> {
  const [r] = await db.select({ id: schema.termsAcceptances.id }).from(schema.termsAcceptances).where(and(eq(schema.termsAcceptances.orderId, orderId), eq(schema.termsAcceptances.method, methodOf(stop)))).limit(1);
  return Boolean(r);
}

/** The block message for Delivered (or Picked Up), or null. */
export async function signatureBlock(orderId: number, st: Record<string, unknown>, stop: SigStop = "delivery"): Promise<string | null> {
  if (signatureMode(st, stop) !== "required" || !signatureWords(st, stop)) return null;
  return (await hasSignature(orderId, stop)) ? null : "The customer's signature is needed first (Customer Signature on this stop).";
}

export async function saveSignature(orderId: number, signerName: string, png: Uint8Array, words: string, by: { userId: number | null; name: string | null }, stop: SigStop = "delivery") {
  const name = signerName.trim().slice(0, 120);
  if (!name) throw new Error("Type the customer's name.");
  if (png.length < 200) throw new Error("Ask the customer to sign in the box.");
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) throw new Error("Order not found.");
  const { saveDeliveryPhoto } = await import("@/lib/delivery-photos");
  const photo = await saveDeliveryPhoto(orderId, stop, png, by);
  const { recordTermsAcceptance } = await import("@/lib/rental-terms");
  const id = await recordTermsAcceptance({
    orderId,
    customerId: o.customerId,
    phone: o.textPhone ?? null,
    termsVersion: `${stop}-signature`,
    termsText: words,
    method: methodOf(stop),
    acceptanceStatement: `${words} Signed by ${name} on the driver's phone; collected by ${by.name ?? "staff"}.`,
    userId: by.userId,
    pageUrl: `delivery-photo:${photo.id}`,
  });
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "delivery.signature_saved", entityType: "order", entityId: String(orderId), after: { signer: name, photoId: photo.id, termsId: id, stop } });
  return { termsId: id, photoId: photo.id };
}
