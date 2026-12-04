import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * WF-166 / CR-B94 (Other, Dec 3, 2026): the "contract" email. The rental agreement is the terms the customer accepts on
 * our review-and-pay page, so this email sends the customer that page's link for their order ({link}). When they have
 * already accepted, the signed copy (the same PDF staff download, made from the stored acceptance) is attached.
 *
 * Behind contractEmailOn (Off). The subject and words are new customer words: a draft until the Owner ticks
 * contractEmailWordsApproved; until then nothing can be sent. Owner and Secretary, from the order page, by hand only
 * (no automatic sending). Free: our own page and PDF, no paid e-signature service.
 * Open question for Abraham (parked): is a separate contracts module wanted (contract templates per item, signatures
 * at delivery)? This works without it.
 */
export const CONTRACT_BLANKS = ["{name}", "{order}", "{link}"] as const;

export type ContractRules = { on: boolean; ready: boolean; subject: string; words: string };

export function contractRules(st: Record<string, unknown>): ContractRules {
  const subject = String(st.contractEmailSubjectDraft ?? "").trim();
  const words = String(st.contractEmailWordsDraft ?? "").trim();
  const on = st.contractEmailOn === true;
  return { on, ready: on && st.contractEmailWordsApproved === true && Boolean(subject) && words.includes("{link}"), subject, words };
}

/** The words with the blanks filled. */
export function fillContract(words: string, v: { name: string; order: string; link: string }): string {
  return words.split("{name}").join(v.name).split("{order}").join(v.order).split("{link}").join(v.link);
}

export const CONTRACT_MESSAGES = {
  off: "The rental agreement email is Off (Settings).",
  words: "The rental agreement email words are not approved yet (Settings > Customer words).",
  order: "That order was not found.",
  email: "This customer has no email address.",
  failed: "The email could not be sent. Please try again.",
  nothing: "Nothing to send: this order has no signed agreement yet, and its page does not ask for the Terms (order not waiting for payment, or the Terms are Off for the pay page).",
} as const;

export async function sendContractEmail(orderId: number, by: { userId: number | null }): Promise<{ ok: boolean; message: string }> {
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const r = contractRules(st);
  if (!r.on) return { ok: false, message: CONTRACT_MESSAGES.off };
  if (!r.ready) return { ok: false, message: CONTRACT_MESSAGES.words };
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: CONTRACT_MESSAGES.order };
  const [c] = o.customerId ? await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1) : [];
  const to = (c?.email ?? "").trim();
  if (!to) return { ok: false, message: CONTRACT_MESSAGES.email };
  const { payPageLink } = await import("@/lib/rental-terms");
  const { orderNumber } = await import("@/lib/order-number");
  const v = { name: String(c?.name ?? "").trim().split(/\s+/)[0] || "there", order: orderNumber(o.id), link: payPageLink(o.id) };
  // the newest acceptance, if any: its signed copy goes with the email
  const [acc] = await db.select({ id: schema.termsAcceptances.id }).from(schema.termsAcceptances).where(eq(schema.termsAcceptances.orderId, o.id)).orderBy(desc(schema.termsAcceptances.acceptedAt), desc(schema.termsAcceptances.id)).limit(1);
  // Audit (Dec 4): with no signed copy, the email only makes sense when its link really shows the Terms to accept
  if (!acc && !(o.status === "PENDING_PAYMENT" && (await (await import("@/lib/terms-scope")).termsOnFor("pay")))) return { ok: false, message: CONTRACT_MESSAGES.nothing };
  const attachments: { filename: string; content: string }[] = [];
  if (acc) {
    const copy = await (await import("@/lib/signed-copy")).signedCopyPdf(acc.id);
    if (copy) attachments.push({ filename: `rental-agreement-${v.order}.pdf`, content: copy.pdf.toString("base64") });
  }
  const { sendEmail } = await import("@/lib/notify");
  const res = await sendEmail(to, fillContract(r.subject, v), fillContract(r.words, v), attachments).catch(() => ({ sent: false }));
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "order.contract_email", entityType: "order", entityId: String(o.id), after: { to, sent: Boolean(res.sent), signedCopy: Boolean(acc) } });
  return res.sent ? { ok: true, message: `Rental agreement emailed to ${to}${acc ? " with the signed copy" : ""}.` } : { ok: false, message: CONTRACT_MESSAGES.failed };
}
