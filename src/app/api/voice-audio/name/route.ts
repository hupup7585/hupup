import { verifyNameVoiceLink } from "@/lib/signed-link";
import { nameVoiceAudio } from "@/lib/name-voice";

export const dynamic = "force-dynamic";

/**
 * A household name in the hotline voice (Puck) at the Owner's name speed (Abraham, Nov 25, 2026, 12:36). Made by Google
 * once (normally inside the call step already, Hotline A item 7), then kept, so the same name at the same speed is
 * never made twice. Signed links only.
 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const v = verifyNameVoiceLink(u.searchParams.get("t"), u.searchParams.get("r"), u.searchParams.get("sig"));
  if (!v) return new Response("Forbidden", { status: 403 });
  if (!process.env.GOOGLE_TTS_API_KEY) return new Response("Not active yet", { status: 404 });
  const audio = await nameVoiceAudio(v.text, v.rate);
  if (!audio) return new Response("Voice not available", { status: 502 });
  return new Response(new Uint8Array(audio), { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "public, max-age=86400" } });
}
