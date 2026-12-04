import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Google speech (Abraham, Dec 3, 2026, 8:34 PM ET): the stream relay (cloudflare/stt-stream-worker.js) sends one
 * speaking step's audio here once, after the step's stream stops. The step's own signed token is checked (made from
 * the call SID and the stream name with the Twilio auth token, so nothing else can post); the audio is typed up by
 * Google and dropped, never saved. At most about 1 minute of 8 kHz audio is accepted.
 */
const MAX_BYTES = 8000 * 70;

export async function POST(req: Request) {
  let j: { callSid?: unknown; name?: unknown; token?: unknown; hints?: unknown; audio?: unknown };
  try {
    j = (await req.json()) as typeof j;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const audio = Buffer.from(String(j.audio ?? ""), "base64");
  if (audio.length > MAX_BYTES) return NextResponse.json({ ok: false }, { status: 413 });
  const se = await import("@/lib/speech-engine");
  const { getSettings } = await import("@/lib/settings");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const r = await se.receiveStreamAudio(
    { callSid: String(j.callSid ?? ""), name: String(j.name ?? ""), token: String(j.token ?? ""), hints: String(j.hints ?? ""), audio },
    { timeoutMs: se.googleTimeoutMs(st) + 2000 },
  );
  return NextResponse.json({ ok: r.ok }, { status: r.ok ? 200 : 403 });
}
