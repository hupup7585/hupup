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
export type SigMode = "off" | "optional" | "required";
export function signatureMode(st: Record<string, unknown>): SigMode {
  const v = st.signatureAtDelivery;
  return v === "optional" || v === "required" ? v : "off";
}
export function signatureWords(st: Record<string, unknown>): string | null {
  const w = String(st.signatureWordsDraft ?? "").trim();
  return st.signatureWordsApproved === true && w ? w : null;
}
export const SIGNATURE_METHOD = "delivery_signature";

export async function hasSignature(orderId: number): Promise<boolean> {
  const [r] = await db.select({ id: schema.termsAcceptances.id }).from(schema.termsAcceptances).where(and(eq(schema.termsAcceptances.orderId, orderId), eq(schema.termsAcceptances.method, SIGNATURE_METHOD))).limit(1);
  return Boolean(r);
}

/** The block message for Delivered, or null. */
export async function signatureBlock(orderId: number, st: Record<string, unknown>): Promise<string | null> {
  if (signatureMode(st) !== "required" || !signatureWords(st)) return null;
  return (await hasSignature(orderId)) ? null : "The customer's signature is needed first (Customer Signature on this stop).";
}

export async function saveSignature(orderId: number, signerName: string, png: Uint8Array, words: string, by: { userId: number | null; name: string | null }) {
  const name = signerName.trim().slice(0, 120);
  if (!name) throw new Error("Type the customer's name.");
  if (png.length < 200) throw new Error("Ask the customer to sign in the box.");
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) throw new Error("Order not found.");
  const { saveDeliveryPhoto } = await import("@/lib/delivery-photos");
  const photo = await saveDeliveryPhoto(orderId, "delivery", png, by);
  const { recordTermsAcceptance } = await import("@/lib/rental-terms");
  const id = await recordTermsAcceptance({
    orderId,
    customerId: o.customerId,
    phone: o.textPhone ?? null,
    termsVersion: "delivery-signature",
    termsText: words,
    method: SIGNATURE_METHOD,
    acceptanceStatement: `${words} Signed by ${name} on the driver's phone; collected by ${by.name ?? "staff"}.`,
    userId: by.userId,
    pageUrl: `delivery-photo:${photo.id}`,
  });
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "delivery.signature_saved", entityType: "order", entityId: String(orderId), after: { signer: name, photoId: photo.id, termsId: id } });
  return { termsId: id, photoId: photo.id };
}
