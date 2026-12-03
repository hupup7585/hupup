import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { field } from "@/lib/sola";
import { alertOwner, withCallbackAlert } from "@/lib/ops-alerts";
import { processSolaNotice } from "@/lib/sola-notice";
import { logWebhookHit, parseSolaBody, signatureMatch } from "@/lib/sola-webhook-log";

export const dynamic = "force-dynamic";

/** Sola Payments (Cardknox) transaction webhook. A failure emails the Owner and returns 500 so Sola sends it again. */
export async function POST(req: Request) {
  return withCallbackAlert("Sola", () => handle(req));
}

/**
 * Order 1094 (Nov 29, 2026): every notice is written down (src/lib/sola-webhook-log.ts, Admin > System status), a form
 * or a JSON body is read, and a refused one is logged and emailed to the Owner, never silent.
 */
async function handle(req: Request): Promise<Response> {
  const raw = await req.text();
  const contentType = req.headers.get("content-type");
  const { fields, format } = parseSolaBody(raw, contentType);
  const signature = req.headers.get("ck-signature");
  const inv = field(fields, "xInvoice") ?? "(no invoice)";
  const ref = field(fields, "xRefNum") ?? "(no reference)";

  const pin = process.env.SOLA_WEBHOOK_PIN;
  // Payments deep check item 16: the refused-notice email gap is an Admin value (default 60 minutes, today)
  const alertMinutes = (await import("@/lib/payment-timing")).paymentTiming("paySolaNoticeAlertMinutes", (await (await import("@/lib/settings")).getSettings().catch(() => ({}))) as Record<string, unknown>);
  if (!pin) {
    console.error("SOLA_WEBHOOK_PIN not set - rejecting webhook");
    await logWebhookHit({ fields, format, contentType, status: 503, answer: "Webhook PIN not configured", reason: "SOLA_WEBHOOK_PIN is not set in Vercel", signature: "not_checked" });
    // Deep check Nov 30 17:58 D23: as B5, at most one email an hour (anyone can post here; every post is still logged)
    const pinClaim = await db
      .execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES ('lock:sola-no-pin-alert', '"sent"'::jsonb, now())
        ON CONFLICT (key) DO UPDATE SET updated_at = now() WHERE app_settings.updated_at < now() - (${alertMinutes} * interval '1 minute') RETURNING key`)
      .catch(() => ({ rows: [] as unknown[] }));
    if (pinClaim.rows.length) await alertOwner("a Sola payment notice could not be checked", `Sola sent a payment notice for invoice ${inv} (reference ${ref}), but SOLA_WEBHOOK_PIN is not set in Vercel, so it was not counted. Sola sends it again; the order is also checked against Sola's own report before its hold is released.`, { type: "payment_callback", id: ref }).catch(() => null);
    return new Response("Webhook PIN not configured", { status: 503 });
  }
  const how = signatureMatch(fields, raw, signature, pin, format);
  if (!how) {
    // Order 1094: a refused notice was silent (no log, no email), so a paid order stayed "Not paid"
    const reason = signature ? "the ck-signature did not match SOLA_WEBHOOK_PIN" : "no ck-signature header";
    console.error(`[sola webhook] refused for ${inv} ref ${ref}: ${reason}`);
    await logWebhookHit({ fields, format, contentType, status: 401, answer: "Bad signature", reason, signature: signature ? "mismatch" : "missing" });
    // Deep check Nov 30 03:00 Z13: anyone can post here, so the Owner's email goes out at most once an hour (each refused
    // notice is still logged in Admin > System status)
    // Deep check Nov 30 11:58 B5 (Z13 not fixed for posts at the same moment): the hour is claimed in one statement (as
    // Z19), so 20 posts at once send one email, not 20
    const claim = await db
      .execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES ('lock:sola-refused-alert', '"sent"'::jsonb, now())
        ON CONFLICT (key) DO UPDATE SET updated_at = now() WHERE app_settings.updated_at < now() - (${alertMinutes} * interval '1 minute') RETURNING key`)
      .catch(() => ({ rows: [] as unknown[] }));
    if (claim.rows.length) await alertOwner("a Sola payment notice was rejected", `Sola sent a payment notice for invoice ${inv} (reference ${ref}) that was refused: ${reason}, so it was not counted. Check that the PIN in Sola (Settings, Webhooks) and SOLA_WEBHOOK_PIN in Vercel are the same. The order is checked against Sola's own report before its hold is released. Every notice is listed in Admin > System status.`, { type: "payment_callback", id: ref }).catch(() => null);
    return new Response("Bad signature", { status: 401 });
  }
  try {
    const res = await processSolaNotice(fields);
    await logWebhookHit({ fields, format, contentType, status: res.status, answer: await res.clone().text(), signature: how });
    return res;
  } catch (e) {
    await logWebhookHit({ fields, format, contentType, status: 500, answer: "error", reason: ((e as Error)?.message ?? String(e)).slice(0, 200), signature: how });
    throw e;
  }
}
