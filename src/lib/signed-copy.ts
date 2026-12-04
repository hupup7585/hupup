import { and, asc, eq } from "drizzle-orm";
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
  pickup_signature: "Signed at pickup", // delivery idea #3 (signatureAtPickup, Off)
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

/**
 * New plan WF-10-4 (Dec 3, 2026): the order's changes record, from every Edit Order save (the activity log keeps what
 * changed: dates, items, quantities, amounts). Staff only, behind the Owner's switch amendmentPdfOn (default Off).
 * Sending it to the customer would need words Abraham approves, so it is a download for staff.
 */
export async function orderChanges(orderId: number) {
  const rows = await db
    .select({ at: schema.auditLog.createdAt, userId: schema.auditLog.userId, after: schema.auditLog.after })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId)), eq(schema.auditLog.action, "order.edited")))
    .orderBy(asc(schema.auditLog.createdAt), asc(schema.auditLog.id));
  const users = new Map((await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers)).map((u) => [u.id, u.name]));
  return rows
    .map((r) => ({ at: r.at, by: (r.userId && users.get(r.userId)) || "Staff", changes: (((r.after ?? {}) as { changes?: unknown }).changes as string[] | undefined) ?? [] }))
    .filter((r) => Array.isArray(r.changes) && r.changes.length > 0);
}

export async function amendmentLines(orderId: number): Promise<string[]> {
  const list = await orderChanges(orderId);
  const out = [`Order ${orderNumber(orderId)}: changes after booking`, ""];
  if (!list.length) return [...out, "No changes were saved with Edit Order."];
  list.forEach((c, i) => {
    out.push(`Change ${i + 1}: ${nyStamp(c.at)} (New York time), by ${c.by}`);
    for (const line of c.changes) out.push(...wrap(`- ${String(line)}`));
    out.push("");
  });
  return out;
}

export async function amendmentPdf(orderId: number): Promise<Buffer | null> {
  const [o] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return null;
  const { receiptPdf } = await import("@/lib/paid-extras");
  return receiptPdf(await amendmentLines(orderId));
}
