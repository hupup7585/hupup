import { readTwilioRequest, twiml } from "@/lib/http/twilio-request";
import { config } from "@/lib/config";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** Recording Studio item 36: record by phone (Twilio signature checked). Off unless studioPhoneRecordOn. */
export async function POST(req: Request, { params }: { params: Promise<{ step: string }> }) {
  const { step } = await params;
  const { ok, body, query } = await readTwilioRequest(req);
  if (!ok) return new Response("Invalid signature", { status: 403 });
  const { phoneRecordStep, saveTwilioRecording } = await import("@/lib/studio/phone-record");
  try {
    const st = (await getSettings()) as unknown as Record<string, unknown>;
    return twiml(await phoneRecordStep(step, body, query, st, { baseUrl: config.baseUrl(), voice: config.voice(), save: async (u, s) => { await saveTwilioRecording(u, s); } }));
  } catch (e) {
    console.error("[studio-phone] error", step, e);
    return twiml('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>');
  }
}
