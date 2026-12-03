import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderNumber } from "@/lib/orders";
import { nyStamp } from "@/lib/reports";

/**
 * New plan WF-10-3 (Website-First p.8, Dec 3, 2026): a PDF copy of each terms acceptance on an order: who accepted, how,
 * when (New York time), the terms version, the fingerprint and the exact terms text. It is made from the stored record,
 * which never changes, so every download is the same copy. Staff only (Orders screen), behind the Owner's switch
 * signedCopyPdfOn (default Off). Free: the PDF is built here, no paid e-signature service.
 */
export const METHOD_WORDS: Record<string, string> = {
  web_checkbox: "Ticked the box on the payment page",
  web_continue: "Pressed Continue on the payment page",
  phone_hash: "Pressed # on the phone line",
  staff_read: "Read to the customer by staff",
  staff_phone: "Accepted by phone with staff",
  staff_text: "Accepted by text",
  staff_email: "Accepted by email",
  staff_in_person: "Accepted in person",
  delivery_signature: "Signed on delivery",
};

/** Long lines cut at spaces to fit the page. */
export function wrap(text: string, width = 92): string[] {
  const out: string[] = [];
  for (const para of text.replace(/\r/g, "").split("\n")) {
    let line = "";
    for (const w of para.split(/\s+/).filter(Boolean)) {
      if (line && (line + " " + w).length > width) {
        out.push(line);
        line = w;
      } else line = line ? `${line} ${w}` : w;
      while (line.length > width) {
        out.push(line.slice(0, width));
        line = line.slice(width);
      }
    }
    out.push(line);
  }
  return out;
}

export type TermsRow = typeof schema.termsAcceptances.$inferSelect;

export async function signedCopyLines(r: TermsRow): Promise<string[]> {
  const { termsHash } = await import("@/lib/rental-terms");
  const same = termsHash(r.termsText) === r.termsHash;
  const money = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
  return [
    `Rental terms accepted: order ${orderNumber(r.orderId)}`,
    "",
    `Accepted: ${nyStamp(r.acceptedAt)} (New York time)`,
    `How: ${METHOD_WORDS[r.method] ?? r.method}`,
    ...(r.phone ? [`Customer phone: ${r.phone}`] : []),
    ...(r.callerPhone ? [`Call from: ${r.callerPhone}`] : []),
    ...(r.amountCents != null ? [`Amount: ${money(r.amountCents)}`] : []),
    `Terms version: ${r.termsVersion}`,
    `Fingerprint (SHA-256): ${r.termsHash}`,
    same ? "The terms below match the fingerprint." : "WARNING: the terms below do not match the fingerprint.",
    `Record number: ${r.id}`,
    "",
    "What the customer acted on:",
    ...wrap(r.acceptanceStatement),
    "",
    "The terms:",
    ...wrap(r.termsText),
  ];
}

export async function acceptancesFor(orderId: number) {
  return db
    .select({ id: schema.termsAcceptances.id, method: schema.termsAcceptances.method, termsVersion: schema.termsAcceptances.termsVersion, acceptedAt: schema.termsAcceptances.acceptedAt })
    .from(schema.termsAcceptances)
    .where(eq(schema.termsAcceptances.orderId, orderId))
    .orderBy(asc(schema.termsAcceptances.acceptedAt), asc(schema.termsAcceptances.id));
}

/** The PDF for one acceptance, or null when not found. */
export async function signedCopyPdf(id: number): Promise<{ pdf: Buffer; orderId: number } | null> {
  const [r] = await db.select().from(schema.termsAcceptances).where(eq(schema.termsAcceptances.id, id)).limit(1);
  if (!r) return null;
  const { receiptPdf } = await import("@/lib/paid-extras");
  return { pdf: receiptPdf(await signedCopyLines(r)), orderId: r.orderId };
}
