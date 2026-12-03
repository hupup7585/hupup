import { config } from "@/lib/config";
import { getTwilio } from "@/lib/twilio-client";

/**
 * Call recording (Abraham O). Starts only after the caller has heard the recording notice. Card numbers and CVVs are
 * never collected on calls (payment happens on Sola's secure page from a texted link); if card entry is ever added to
 * a call, call pauseRecording() before it and resumeRecording() after it.
 */
export async function startRecording(callSid: string): Promise<boolean> {
  const tw = getTwilio();
  if (!tw) return false;
  try {
    await tw.calls(callSid).recordings.create({
      recordingStatusCallback: `${config.baseUrl()}/api/voice/call-recording`,
      recordingStatusCallbackMethod: "POST",
      recordingChannels: "dual",
    });
    return true;
  } catch (e) {
    console.error("[recording] could not start", e);
    return false;
  }
}

export async function pauseRecording(callSid: string) {
  const tw = getTwilio();
  if (!tw) return;
  await tw.calls(callSid).recordings("Twilio.CURRENT").update({ status: "paused", pauseBehavior: "skip" });
}

export async function resumeRecording(callSid: string) {
  const tw = getTwilio();
  if (!tw) return;
  await tw.calls(callSid).recordings("Twilio.CURRENT").update({ status: "in-progress" });
}

/**
 * New plan C3 (Rental spec 10.2): how long call recordings are kept. Admin "callRecordingKeepDays": 0 (today) keeps
 * every recording; a number of days removes, once a day, the call recordings (never voicemails) of calls older than
 * that from Twilio, and marks the call. At most 50 a run.
 */
export async function removeOldCallRecordings(now = new Date()): Promise<number> {
  const { getSettings } = await import("@/lib/settings");
  const days = Number(((await getSettings()) as { callRecordingKeepDays?: unknown }).callRecordingKeepDays ?? 0);
  if (!Number.isFinite(days) || days <= 0) return 0;
  const { and, isNotNull, lt, sql } = await import("drizzle-orm");
  const { db, schema } = await import("@/lib/db");
  const cutoff = new Date(now.getTime() - days * 86_400_000);
  const rows = await db
    .select({ callSid: schema.callSessions.callSid, data: schema.callSessions.data })
    .from(schema.callSessions)
    .where(and(lt(schema.callSessions.startedAt, cutoff), isNotNull(sql`${schema.callSessions.data}->>'recordingSid'`)))
    .limit(50);
  const tw = getTwilio();
  if (!tw) return 0;
  let n = 0;
  for (const r of rows) {
    const sid = r.data.recordingSid!;
    try {
      await tw.recordings(sid).remove();
    } catch (e) {
      if ((e as { status?: number }).status !== 404) {
        console.error("[recording] could not remove", sid, e);
        continue;
      }
    }
    const { recordingSid: _s, recordingUrl: _u, ...rest } = r.data;
    const { eq } = await import("drizzle-orm");
    await db.update(schema.callSessions).set({ data: { ...rest, recordingRemovedAt: now.toISOString() } }).where(eq(schema.callSessions.callSid, r.callSid));
    n++;
  }
  return n;
}
