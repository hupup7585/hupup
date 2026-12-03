import twilio from "twilio";
import { readTwilioRequest, twiml, EMPTY_TWIML } from "@/lib/http/twilio-request";
import { handleInboundSms } from "@/lib/sms-inbound";
import { alertTextFailed } from "@/lib/sms-incoming-alert";

export const dynamic = "force-dynamic";

/** Twilio "A message comes in" webhook for the hotline number. */
export async function POST(req: Request) {
  const { ok, body } = await readTwilioRequest(req);
  if (!ok) return new Response("Invalid signature", { status: 403 });
  try {
    const r = await handleInboundSms(body);
    const resp = new twilio.twiml.MessagingResponse();
    if (r.reply) resp.message(r.reply);
    return twiml(resp.toString());
  } catch (e) {
    // Deep check Dec 2 item 11 (M): an error here returned 500 (Twilio error 11200, no reply, nobody told). Now an empty
    // answer (no reply text) and an Owner alert at most once an hour, with the sender's number so staff can follow up
    console.error("[sms incoming] could not handle a text", e);
    await alertTextFailed(body.From, e);
    return twiml(EMPTY_TWIML);
  }
}

