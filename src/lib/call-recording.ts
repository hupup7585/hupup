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
    const { recordingSid: _s, recordingUrl: _u, recordingText: _t, recordingTextStatus: _ts, ...rest } = r.data; // A24: the typed-up words go with it
    const { eq } = await import("drizzle-orm");
    await db.update(schema.callSessions).set({ data: { ...rest, recordingRemovedAt: now.toISOString() } }).where(eq(schema.callSessions.callSid, r.callSid));
    n++;
  }
  return n;
}

/**
 * A24 (Complete Rental System checklist p.23, Abraham's approved list Dec 3, 2026): call transcription. With Admin
 * "callTranscriptionOn" (Off) and call recording on, a finished call recording is typed up by the same Google
 * Speech-to-Text the voicemails use and kept on the call (Call Log). Costs money per minute, so it is Off. Claimed once
 * (a repeated callback never types it up twice); removed together with the recording (keep days).
 */
export function callTranscriptionOn(s: Record<string, unknown> | null | undefined): boolean {
  return s?.callTranscriptionOn === true && s?.callRecording === true;
}

export async function transcribeCallRecording(callSid: string, fetcher?: typeof fetch): Promise<"done" | "skipped" | "failed"> {
  const { getSettings } = await import("@/lib/settings");
  if (!callTranscriptionOn((await getSettings()) as unknown as Record<string, unknown>)) return "skipped";
  const stt = await import("@/lib/speech-to-text");
  if (!stt.sttActive()) return "skipped";
  const { and, eq, isNull, sql } = await import("drizzle-orm");
  const { db, schema } = await import("@/lib/db");
  // claim: only a call with a recording and no transcript started yet
  const [row] = await db
    .update(schema.callSessions)
    .set({ data: sql`${schema.callSessions.data} || '{"recordingTextStatus":"pending"}'::jsonb` })
    .where(and(eq(schema.callSessions.callSid, callSid), isNull(sql`${schema.callSessions.data}->>'recordingTextStatus'`), sql`${schema.callSessions.data}->>'recordingUrl' IS NOT NULL`))
    .returning();
  const url = row?.data?.recordingUrl;
  if (!url) return "skipped";
  const save = async (patch: Record<string, unknown>) => {
    const [cur] = await db.select({ data: schema.callSessions.data }).from(schema.callSessions).where(eq(schema.callSessions.callSid, callSid)).limit(1);
    await db.update(schema.callSessions).set({ data: { ...(cur?.data ?? {}), ...patch } as never }).where(eq(schema.callSessions.callSid, callSid));
  };
  try {
    let wav: Buffer | null = null;
    for (let i = 0; i < 4 && !wav; i++) {
      wav = await stt.fetchRecordingWav(url, fetcher);
      if (!wav && i < 3) await new Promise((r) => setTimeout(r, 400));
    }
    if (!wav) throw new Error("recording not available");
    const parts: string[] = [];
    for (const piece of stt.wavPieces(wav)) parts.push(await stt.recognize(piece, [], fetcher));
    const text = parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    await save({ recordingText: text || null, recordingTextStatus: text ? "completed" : "failed" });
    return text ? "done" : "failed";
  } catch (e) {
    console.error("[call transcription] failed", callSid, e);
    await save({ recordingTextStatus: "failed" });
    return "failed";
  }
}
