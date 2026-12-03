import { readTwilioRequest, twiml } from "@/lib/http/twilio-request";

export const dynamic = "force-dynamic";

/**
 * A30: the phone company asks what to do with a call placed from the Admin phone bar (the TwiML App's voice address).
 * Signature checked like every phone request; every rule checked again (switch, staff browser, number, Shabbos and Yom
 * Tov, preview guard); the customer sees the business's callback number. Kept apart from the hotline steps, so these
 * calls never appear as callers in the Call Log.
 */
export async function POST(req: Request) {
  const { ok, body } = await readTwilioRequest(req);
  if (!ok) return new Response("Invalid signature", { status: 403 });
  const { getSettings } = await import("@/lib/settings");
  const { restNow } = await import("@/lib/sms");
  const { softphoneOutTwiml } = await import("@/lib/softphone");
  const settings = (await getSettings()) as unknown as Record<string, unknown>;
  const guarded = (await import("@/lib/preview-write-guard")).previewRefuses("phone bar call");
  const r = softphoneOutTwiml({ from: body.From, to: body.To }, guarded ? { ...settings, softphoneOn: false } : settings, restNow());
  const { db, schema } = await import("@/lib/db");
  await db.insert(schema.auditLog).values({ userId: null, action: r.ok ? "phone.phone_bar_call" : "phone.phone_bar_call_refused", entityType: "call", entityId: body.CallSid || "none", before: null, after: { from: body.From ?? null, to: r.ok ? r.to : null, result: r.ok ? "placed" : r.reason } });
  return twiml(r.xml);
}
