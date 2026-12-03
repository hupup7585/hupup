import { codeSwitch } from "@/lib/code-switches";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { NEW_EMAIL_LIVE } from "@/lib/config";
import { SMS_TERMS_V2_LIVE } from "@/lib/sms-terms-v2";
import { PAY_ENV_NAMES, phonePayConfigured } from "@/lib/phone-pay";
import { sttActive } from "@/lib/speech-to-text";

/**
 * Abraham EE: "Everything should work and run real." This lists every feature that can't run for real yet because of
 * an outside blocker (shown as "Not active yet: <reason>" in Admin), and scans the database for simulated test data.
 * Read-only: nothing is changed or deleted here.
 */

export type Blocker = { key: string; area: string; active: boolean; reason: string; where: string };

/** The info@ line on this page, from what really happened (src/lib/inbound-email-health.ts). */
async function inboundCatalogStatus(env: Record<string, string | undefined>): Promise<{ active: boolean; reason: string }> {
  const { inboundEmailHealth } = await import("@/lib/inbound-email-health");
  const h = await inboundEmailHealth(env).catch(() => null);
  if (!h) return { active: false, reason: "Could not check the info@ mail status." };
  if (h.warning) return { active: false, reason: h.warning };
  if (h.lastReceivedAt) return { active: true, reason: "" };
  const secret = h.source === "set" ? "INBOUND_EMAIL_SECRET is set in Vercel" : "the secret is made from AUTH_SECRET (INBOUND_EMAIL_SECRET is not set in Vercel)";
  return { active: false, reason: `No info@ email has reached the Admin Inbox yet. Needs info@ set to "Send to a Worker" (hupup-info-inbox) in Cloudflare Email Routing and one test email; ${secret}.` };
}

export async function blockers(env: Record<string, string | undefined> = process.env): Promise<Blocker[]> {
  const s = await getSettings().catch(() => null);
  const twilio = Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_PHONE_NUMBER);
  return [
    {
      key: "sms",
      area: "Text messages (SMS)",
      active: twilio && Boolean(env.TWILIO_MESSAGING_SERVICE_SID),
      reason: !twilio
        ? "Twilio account details are missing."
        : "Texts need Twilio business verification (KYC) and A2P 10DLC registration; then TWILIO_MESSAGING_SERVICE_SID is added in Vercel.",
      where: "/admin/messages",
    },
    {
      key: "payments",
      area: "Card payments (Sola payment links)",
      active: Boolean(env.SOLA_PAYMENTSITE_NAME && env.SOLA_WEBHOOK_PIN),
      reason: `Sola isn't connected yet: ${[!env.SOLA_PAYMENTSITE_NAME && "SOLA_PAYMENTSITE_NAME", !env.SOLA_WEBHOOK_PIN && "SOLA_WEBHOOK_PIN"].filter(Boolean).join(" and ")} must be added in Vercel.`,
      where: "/admin/bookkeeping?tab=processor",
    },
    {
      key: "email",
      area: "Owner sign-in code by email",
      active: Boolean(env.RESEND_API_KEY),
      reason: "The email sender isn't set up (RESEND_API_KEY in Vercel).",
      where: "/admin/login",
    },
    {
      key: "keypad-pay",
      area: "Pay by keypad during the call (Stripe, backup only; the live choice is Sola PhonePay)",
      active: false,
      reason: phonePayConfigured(env)
        ? "Owner test calls only (Stripe test mode). Goes live for every caller after Abraham approves the pay prompts and a real test payment."
        : `Needs the payment subaccount in Vercel: ${PAY_ENV_NAMES.filter((k) => !env[k]).join(", ")} (and TWILIO_PAY_CONNECTOR if the Stripe connector isn't named Stripe_Connector).`,
      where: "/admin/phone/prompts",
    },
    {
      key: "google-voice",
      area: "Google voice recordings (pre-made phone lines)",
      active: Boolean(env.GOOGLE_TTS_API_KEY),
      reason: "Needs Google Cloud billing (with a $0 budget alert) and a Text-to-Speech key (GOOGLE_TTS_API_KEY). Until then the phone speaks the Twilio Google voice live.",
      where: "/admin/phone/prompts",
    },
    {
      key: "info-catalog",
      area: "Catalog auto-reply to info@ emails",
      // Other bug 1 / audit (Dec 1, 2026): the reply words were approved on Nov 13, 2026; what is left is the mail route.
      // Active once info@ mail has really reached the Admin Inbox through the Worker (the secret matched)
      ...(await inboundCatalogStatus(env)),
      where: "/admin/catalog-send",
    },
    {
      key: "sms-catalog",
      area: "Text CATALOG to the hotline for an automatic reply",
      // On whenever texting is on (Twilio approved texting on Nov 15, 2026; Abraham, Nov 18, 2026)
      active: twilio && Boolean(env.TWILIO_MESSAGING_SERVICE_SID),
      reason: "On once texting is on: needs TWILIO_MESSAGING_SERVICE_SID in Vercel.",
      where: "/admin/messages",
    },
    {
      key: "speech-text",
      area: "Spoken answers typed up and read back (speech to text)",
      // Deep check Nov 27 (item 31): shows what the phone really does (Abraham turned it on Nov 17, 2026)
      active: sttActive(env),
      reason: "Needs a Google Speech-to-Text key (GOOGLE_STT_API_KEY, or GOOGLE_TTS_API_KEY with the Speech API allowed) and GOOGLE_TTS_API_KEY in Vercel.",
      where: "/admin/phone/prompts",
    },
    {
      key: "recording",
      area: "Call recording",
      active: Boolean(s?.callRecording),
      reason: "Off until Abraham approves the recording notice wording and turns it on himself (Phone settings).",
      where: "/admin/phone/settings",
    },
    {
      key: "info-email",
      area: "info@hupupattractions.com on the website",
      active: NEW_EMAIL_LIVE,
      reason: "Waiting for Cloudflare Email Routing to forward info@ to the Gmail address and a test email to arrive.",
      where: "/",
    },
    {
      key: "photos",
      area: "Delivery photos (Cloudflare R2)",
      active: Boolean((env.CLOUDFLARE_R2_WORKERS_TOKEN || env.CLOUDFLARE_API_TOKEN) && env.CLOUDFLARE_ACCOUNT_ID),
      reason: "Needs the Cloudflare token (CLOUDFLARE_R2_WORKERS_TOKEN) and CLOUDFLARE_ACCOUNT_ID in Vercel.",
      where: "/admin/deliveries",
    },
    {
      key: "sms-terms-v2",
      area: "SMS Terms Version 2",
      active: codeSwitch("sms_terms_v2", SMS_TERMS_V2_LIVE),
      reason: "On the preview site only, waiting for Abraham's approval of the text.",
      where: "/sms-terms",
    },
  ];
}

export async function blocker(key: string) {
  return (await blockers()).find((b) => b.key === key) ?? null;
}

export type TestDataFinding = { table: string; label: string; ids: (string | number)[] };

/**
 * Simulated test data looks like: 555-01xx phone numbers (reserved for fiction), call/message ids that aren't real
 * Twilio ids (real ones are CA/SM + 32 hex characters), example.com emails, and the test sign-in numbers.
 */
export async function scanForTestData(): Promise<TestDataFinding[]> {
  const q = async (table: string, label: string, query: ReturnType<typeof sql>) => {
    try {
      const rows = (await db.execute(query)).rows as { id: string | number }[];
      return rows.length ? [{ table, label, ids: rows.map((r) => r.id) }] : [];
    } catch {
      return [];
    }
  };
  const fake = `^\\+1\\d{3}55501\\d{2}$`;
  return [
    ...(await q("customers", "Customers with a 555-01xx test number", sql`SELECT id FROM customers WHERE phone ~ ${fake} ORDER BY id`)),
    ...(await q("customers", "Customers with an example.com email", sql`SELECT id FROM customers WHERE email ILIKE '%@example.%' ORDER BY id`)),
    ...(await q("orders", "Bookings for those test customers", sql`SELECT o.id FROM orders o JOIN customers c ON c.id = o.customer_id WHERE c.phone ~ ${fake} OR c.email ILIKE '%@example.%' ORDER BY o.id`)),
    ...(await q("call_sessions", "Calls that didn't come from Twilio (test call ids)", sql`SELECT call_sid AS id FROM call_sessions WHERE call_sid !~ '^CA[0-9a-f]{32}$' ORDER BY started_at`)),
    ...(await q("call_sessions", "Calls from 555-01xx test numbers", sql`SELECT call_sid AS id FROM call_sessions WHERE from_number ~ ${fake} ORDER BY started_at`)),
    ...(await q("messages", "Texts with test numbers", sql`SELECT id FROM messages WHERE contact_phone ~ ${fake} ORDER BY id`)),
    ...(await q("sms_consents", "Text consent records for test numbers", sql`SELECT id FROM sms_consents WHERE phone ~ ${fake} ORDER BY id`)),
    ...(await q("admin_users", "Staff accounts with test numbers", sql`SELECT id FROM admin_users WHERE phone ~ ${fake} ORDER BY id`)),
    ...(await q("voicemails", "Voicemails from test numbers", sql`SELECT id FROM voicemails WHERE from_number ~ ${fake} ORDER BY id`)),
  ];
}
