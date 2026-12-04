import { currentStaff } from "@/lib/auth";
import { audioHeaders, studioGate } from "../../gate";
import { getRecording, recordingBytes } from "@/lib/prompt-recordings";

export const dynamic = "force-dynamic";

/** A line's recording (the live file or a waiting upload), to open in the studio or play (Owner, switch on). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await studioGate(req, await currentStaff());
  if (g instanceof Response) return g;
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647) return new Response("Not found", { status: 404 });
  const r = await getRecording(id);
  const data = r?.complete ? await recordingBytes(id) : null;
  if (!r || !data) return new Response("Not found", { status: 404 });
  const download = new URL(req.url).searchParams.get("download") === "1";
  if (download) await (await import("@/lib/export-audit")).logExport(g.userId, "line_recording", { id, slot: r.promptKey });
  return new Response(new Uint8Array(data), { headers: audioHeaders(r.contentType, data.length, download ? r.fileName : null) });
}
