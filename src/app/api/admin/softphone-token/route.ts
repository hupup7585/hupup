import { NextResponse } from "next/server";
import { currentStaff } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * A30: a one-hour token for the Admin phone bar (outgoing calls only). Only for the people Click-to-Call: Who May Call
 * allows (Owner only to start), only with the phone bar switch on and the three Twilio values set.
 */
export async function POST() {
  const me = await currentStaff();
  if (!me) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const { getSettings } = await import("@/lib/settings");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const { mayClickToCall } = await import("@/lib/click-to-call");
  const { makeSoftphoneToken, softphoneIdentity, softphoneOn } = await import("@/lib/softphone");
  if (!softphoneOn(st)) return NextResponse.json({ error: "The phone bar is off (Settings, Phone Bar in Admin). It costs money per minute, so it waits for Abraham's yes." }, { status: 403 });
  if (!mayClickToCall(st, me.role)) return NextResponse.json({ error: "Only the Owner can use the phone bar (Settings, Click-to-Call: Who May Call)." }, { status: 403 });
  const token = await makeSoftphoneToken(softphoneIdentity(me.userId));
  if (!token) return NextResponse.json({ error: "The phone bar needs its three Twilio values (TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET, TWILIO_TWIML_APP_SID)." }, { status: 503 });
  return NextResponse.json({ token, identity: softphoneIdentity(me.userId) }, { headers: { "Cache-Control": "no-store" } });
}
