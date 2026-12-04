import { after } from "next/server";
import { runWhileAwake } from "@/lib/cron-schedule";
import { handleVoiceWithDeadline } from "@/lib/ivr/flow";
import { readTwilioRequest, twiml } from "@/lib/http/twilio-request";
import { twimlSummary } from "@/lib/ivr/twiml-log";

export const dynamic = "force-dynamic";
// Phone audit (Dec 4, 2026): P29 waits out a staff phone's ring time and the gap after the reply (about 30 seconds,
// in after()); without this the function could be stopped first and the next phone would wait for the backup step
export const maxDuration = 60;

export async function POST(req: Request, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  const { ok, body, query } = await readTwilioRequest(req);
  if (!ok) return new Response("Invalid signature", { status: 403 });
  // The database is awake for this call anyway: the time-sensitive jobs get a chance to run, after the reply
  after(() => runWhileAwake().catch((e) => console.error("[run while awake]", e)));
  // Deep check Dec 2 item 4: a step over the Admin time limit answers on its own (off by default); the slow run finishes
  const xml = await handleVoiceWithDeadline({ action, query, body, callSid: body.CallSid || "unknown", from: body.From || null }, (p) => after(() => p));
  console.log(twimlSummary(action, xml)); // what the caller heard at this step (recording ids, spoken words)
  return twiml(xml);
}
