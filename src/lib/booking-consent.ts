import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { toE164 } from "@/lib/phone";
import { sendMessage } from "@/lib/sms";
import { ConsentBlockedError, MARKETING_CONFIRMATION_SMS, TRANSACTIONAL_CONFIRMATION_SMS, recordConsent } from "@/lib/sms-consent";
import { smsTermsV2Active, webConsentCopy } from "@/lib/sms-terms-v2";
import { requestPromoByCustomer } from "@/lib/sms-reenroll";

/**
 * Text consent boxes on the pay page and the staff New booking screen (Abraham, approved): two separate boxes, both
 * unchecked, with the same approved wording as /text-alerts. Each checked box is saved the same way as the other
 * consents (exact wording and version, date and time, method, and IP or staff member) and gets the same
 * confirmation text. Promotional consent is never required to book or pay. A number that replied STOP isn't changed.
 */
export type BookingConsentInput = {
  phone: string | null | undefined;
  transactional: boolean;
  marketing: boolean;
  source: "web" | "pos";
  orderId?: number | null;
  ip?: string | null;
  userAgent?: string | null;
  pageUrl?: string | null;
  userId?: number | null;
};

export async function recordBookingConsents(input: BookingConsentInput): Promise<{ saved: ("transactional" | "marketing")[]; stopped: boolean }> {
  const phone = toE164(input.phone ?? "");
  const saved: ("transactional" | "marketing")[] = [];
  if (!phone || (!input.transactional && !input.marketing)) return { saved, stopped: false };
  // Hark for Abraham, Dec 1, 2026 (Payments): a pay page box is saved only with its proof (the order, the IP address,
  // the browser and the page address the customer opened), as the Terms acceptance is; without it nothing is saved
  // and the reason is kept in the activity log (never a consent with no proof)
  if (input.source === "web" && (!input.orderId || !input.ip?.trim() || !input.userAgent?.trim() || !input.pageUrl?.trim())) {
    await db.insert(schema.auditLog).values({
      action: "consent.not_saved_no_proof",
      entityType: "order",
      entityId: input.orderId ? String(input.orderId) : null,
      after: { transactional: input.transactional, marketing: input.marketing, missing: [!input.orderId && "order", !input.ip?.trim() && "IP address", !input.userAgent?.trim() && "browser", !input.pageUrl?.trim() && "page address"].filter(Boolean) },
    });
    return { saved, stopped: false };
  }
  const [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, phone)).limit(1);
  if (c?.smsOptOut) return { saved, stopped: true }; // only START + YES can re-enroll a number that replied STOP
  const copy = webConsentCopy();
  const base = {
    phone,
    source: input.source,
    method: input.source === "web" ? ("checkbox" as const) : ("staff" as const),
    wordingVersion: copy.version,
    response: input.source === "web" ? "checked" : "staff checked the box after reading the wording to the customer",
    orderId: input.orderId ?? null,
    ip: input.ip ?? null,
    userAgent: input.userAgent ?? null,
    pageUrl: input.pageUrl ?? null,
    userId: input.userId ?? null,
    disclosureRead: input.source === "pos" ? true : null,
  };
  let customerId = c?.id ?? null;
  try {
    if (input.transactional) {
      customerId = await recordConsent({ ...base, scope: "transactional", action: "opt_in", wording: copy.transactional });
      saved.push("transactional");
    }
    if (input.marketing && !smsTermsV2Active()) {
      customerId = await recordConsent({ ...base, scope: "marketing", action: "opt_in", wording: copy.marketing });
      saved.push("marketing");
    }
  } catch (e) {
    if (e instanceof ConsentBlockedError) return { saved, stopped: true };
    throw e;
  }
  // One confirmation text per program joined (non-promotional), same as the /text-alerts sign-up
  if (saved.includes("transactional")) await sendMessage({ to: phone, body: TRANSACTIONAL_CONFIRMATION_SMS, kind: "system", event: "consent_confirmation", customerId, orderId: input.orderId ?? null });
  if (saved.includes("marketing")) await sendMessage({ to: phone, body: MARKETING_CONFIRMATION_SMS, kind: "system", event: "consent_confirmation", customerId, orderId: input.orderId ?? null });
  // SMS v3: the promo box only requests the confirmation text (YES within 24 hours signs up)
  if (input.marketing && smsTermsV2Active())
    await requestPromoByCustomer(phone, `${input.source === "web" ? "pay page box" : "New booking (staff)"} (wording ${copy.version}: "${copy.marketing}")${input.orderId ? `, order ${input.orderId}` : ""}${input.userId ? `, staff user ${input.userId}` : ""}`);
  return { saved, stopped: false };
}
