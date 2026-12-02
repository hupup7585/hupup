import { SILENCE_MAX_MS, SILENCE_MIN_MS, silenceWav } from "@/lib/ivr/silence";

/** New plan 9A item 8: a silent clip of the given milliseconds, for the phone's pauses (public, nothing private in it). */
export async function GET(_req: Request, { params }: { params: Promise<{ ms: string }> }) {
  const ms = Number((await params).ms);
  if (!Number.isInteger(ms) || ms < SILENCE_MIN_MS || ms > SILENCE_MAX_MS) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(silenceWav(ms)), { headers: { "Content-Type": "audio/wav", "Cache-Control": "public, max-age=31536000, immutable" } });
}
