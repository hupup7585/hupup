import { readTwilioRequest, twiml } from "@/lib/http/twilio-request";
import { handlePayVoice } from "@/lib/stripe-pay-voice";

export const dynamic = "force-dynamic";

/** The payment subaccount's webhooks (SIP domain voice URL = /api/pay-voice/incoming). Checked with its own token. */
export async function POST(req: Request, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  const { ok, body, query } = await readTwilioRequest(req, process.env.TWILIO_PAY_AUTH_TOKEN);
  if (!ok || !process.env.TWILIO_PAY_AUTH_TOKEN) return new Response("Invalid signature", { status: 403 });
  // Deep check Nov 30 W: an error on this leg never plays Twilio's "application error" (rule B11): the leg hangs up and
  // the hotline call goes on from its own after-payment step, as when the caller hangs up the keypad
  try {
    return twiml(await handlePayVoice(action, query, body));
  } catch (e) {
    console.error("[pay-voice] error", action, e);
    return twiml("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response><Hangup/></Response>");
  }
}
