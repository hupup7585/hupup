import { handleCallStatus } from "@/lib/ivr/flow";
import { readTwilioRequest } from "@/lib/http/twilio-request";

export const dynamic = "force-dynamic";

/** Configure as the phone number's "Call status changes" webhook in Twilio. */
export async function POST(req: Request) {
  const { ok, body } = await readTwilioRequest(req);
  if (!ok) return new Response("Invalid signature", { status: 403 });
  // Hotline A item 10 (Dec 1, 2026): an error in the hang-up handling is logged, never thrown at Twilio
  if (body.CallSid) await handleCallStatus(body.CallSid, body.CallStatus || "").catch((e) => console.error("[call status] hang-up handling failed", body.CallSid, e));
  return new Response(null, { status: 204 });
}
