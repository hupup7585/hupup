import { and, desc, eq, gte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { config } from "@/lib/config";

/*
 * Terms step, press 1 (Abraham, Dec 3, 2026): the caller's request for ONE text with the Terms link. It is recorded
 * with the number, the time and the words heard (scope "terms_link": consent for that one text only, never for order
 * texts or promotions). A number that replied STOP gets the link by email; if it texts START (or START then YES)
 * within 24 hours of the call, the link is texted then, once.
 */
export const TERMS_LINK_SCOPE = "terms_link";
export const TERMS_LINK_WAIT_HOURS = 24;
export const TERMS_LINK_EMAIL_SUBJECT = "Hup Up Attractions Terms and Conditions";

export const termsLinkUrl = () => `${config.siteUrl()}/terms`;

/**
 * The one-text request, kept in the Activity log (number, time, words heard, call, order). It is not a consent record
 * (sms_consents), so it never counts as order-text consent or promotions.
 */
export async function recordTermsLinkRequest(phone: string, wordingHeard: string, callSid: string, orderId?: number | null) {
  await db.insert(schema.auditLog).values({
    userId: null,
    action: "terms_link.text_request",
    entityType: "phone",
    entityId: phone,
    after: { scope: TERMS_LINK_SCOPE, wording: `Pressed 1 on the Terms step for one text with the Terms link, after hearing: "${wordingHeard}"`, callSid, orderId: orderId ?? null, at: new Date().toISOString() },
  });
}

/** A STOP number asked for the link: texted once if it texts START within 24 hours (sendTermsLinkAfterStart). */
export async function rememberTermsLinkAfterStart(phone: string, callSid: string, orderId?: number | null) {
  await db.insert(schema.auditLog).values({ userId: null, action: "terms_link.waiting_for_start", entityType: "phone", entityId: phone, after: { callSid, orderId: orderId ?? null } });
}

/**
 * The number texted START (or confirmed START with YES): a Terms link asked for on a call within the last 24 hours and
 * not sent yet goes out now, once. Returns whether it was sent.
 */
export async function sendTermsLinkAfterStart(phone: string, now = new Date()): Promise<boolean> {
  const since = new Date(now.getTime() - TERMS_LINK_WAIT_HOURS * 3600_000);
  const [waiting] = await db
    .select()
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "terms_link.waiting_for_start"), eq(schema.auditLog.entityType, "phone"), eq(schema.auditLog.entityId, phone), gte(schema.auditLog.createdAt, since)))
    .orderBy(desc(schema.auditLog.createdAt))
    .limit(1);
  if (!waiting) return false;
  const [done] = await db
    .select({ id: schema.auditLog.id })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "terms_link.sent_after_start"), eq(schema.auditLog.entityType, "phone"), eq(schema.auditLog.entityId, phone), gte(schema.auditLog.createdAt, waiting.createdAt)))
    .limit(1);
  if (done) return false;
  // claimed before sending, so two START texts at once send it once
  await db.insert(schema.auditLog).values({ userId: null, action: "terms_link.sent_after_start", entityType: "phone", entityId: phone, after: { waitingId: waiting.id } });
  const { PROMPTS } = await import("@/lib/ivr/prompts");
  const { sendSms } = await import("@/lib/notify");
  const body = PROMPTS.msg_terms_link.text.replace("{link}", termsLinkUrl());
  const r = await sendSms(phone, body, { kind: "system", event: "terms_link_after_start", orderId: (waiting.after as { orderId?: number } | null)?.orderId ?? undefined }).catch(() => ({ sent: false }));
  return Boolean(r.sent);
}

/** The Terms link by email (the same words as the text). */
export async function sendTermsLinkEmail(to: string, body: string): Promise<boolean> {
  const { sendEmail } = await import("@/lib/notify");
  const r = await sendEmail(to, TERMS_LINK_EMAIL_SUBJECT, body).catch(() => ({ sent: false }));
  return Boolean(r.sent);
}
