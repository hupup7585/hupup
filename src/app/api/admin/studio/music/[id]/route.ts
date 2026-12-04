import { currentStaff } from "@/lib/auth";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { audioHeaders, studioGate } from "../../gate";

export const dynamic = "force-dynamic";

/** One of the phone line's hold songs as a single WAV, for the studio's music library (Owner, switch on). Read only. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await studioGate(req, await currentStaff());
  if (g instanceof Response) return g;
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647) return new Response("Not found", { status: 404 });
  const [t] = await db.select().from(schema.musicTracks).where(eq(schema.musicTracks.id, id)).limit(1);
  if (!t || !t.complete || t.trashedAt || t.pieces <= 0) return new Response("Not found", { status: 404 });
  const { r2Get } = await import("@/lib/r2");
  const { joinWav, pieceKey } = await import("@/lib/music");
  const parts: Uint8Array[] = [];
  for (let n = 0; n < Math.min(t.pieces, 120); n++) {
    const r = await r2Get(pieceKey(t.id, n));
    if (!r.ok) return new Response("Not found", { status: 404 });
    parts.push(new Uint8Array(await r.arrayBuffer()).subarray(44)); // each piece is a WAV; keep only the sound
  }
  const wav = joinWav(parts);
  return new Response(new Uint8Array(wav), { headers: audioHeaders("audio/wav", wav.length, null) });
}
