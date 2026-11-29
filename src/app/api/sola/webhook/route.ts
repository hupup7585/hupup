import { field, verifyWebhookSignature } from "@/lib/sola";
import { alertOwner, withCallbackAlert } from "@/lib/ops-alerts";
import { processSolaNotice } from "@/lib/sola-notice";

export const dynamic = "force-dynamic";

/** Sola Payments (Cardknox) transaction webhook. A failure emails the Owner and returns 500 so Sola sends it again. */
export async function POST(req: Request) {
  return withCallbackAlert("Sola", () => handle(req));
}

async function handle(req: Request): Promise<Response> {
  const raw = await req.text();
  const fields: Record<string, string> = {};
  new URLSearchParams(raw).forEach((v, k) => {
    fields[k] = v;
  });

  const pin = process.env.SOLA_WEBHOOK_PIN;
  if (!pin) {
    console.error("SOLA_WEBHOOK_PIN not set - rejecting webhook");
    await alertOwner("a Sola payment notice could not be checked", `Sola sent a payment notice for invoice ${field(fields, "xInvoice") ?? "(no invoice)"} (reference ${field(fields, "xRefNum") ?? "none"}), but SOLA_WEBHOOK_PIN is not set in Vercel, so it was not counted. Sola sends it again; the order is also checked against Sola's own report before its hold is released.`, { type: "payment_callback", id: field(fields, "xRefNum") ?? "sola" }).catch(() => null);
    return new Response("Webhook PIN not configured", { status: 503 });
  }
  if (!verifyWebhookSignature(fields, req.headers.get("ck-signature"), pin)) {
    // Order 1094 (Nov 29, 2026): a rejected notice was silent (no log, no email), so a paid order stayed "Not paid".
    // Now it is logged (field names only, never card data) and the Owner is emailed; the safety net in
    // src/lib/sola-confirm.ts still finds the sale in Sola's own report
    const inv = field(fields, "xInvoice") ?? "(no invoice)";
    const ref = field(fields, "xRefNum") ?? "(no reference)";
    console.error(`[sola webhook] bad signature for ${inv} ref ${ref}; header ${req.headers.get("ck-signature") ? "present" : "missing"}; fields ${Object.keys(fields).sort().join(",")}`);
    await alertOwner("a Sola payment notice was rejected", `Sola sent a payment notice for invoice ${inv} (reference ${ref}) whose signature did not match SOLA_WEBHOOK_PIN, so it was not counted. Check that the PIN in Sola (Settings, Webhooks) and SOLA_WEBHOOK_PIN in Vercel are the same. The order is checked against Sola's own report before its hold is released.`, { type: "payment_callback", id: ref }).catch(() => null);
    return new Response("Bad signature", { status: 401 });
  }
  return processSolaNotice(fields);
}
