import { currentStaff } from "@/lib/auth";
import { audioHeaders, studioGate } from "../../gate";
import { getStudioFile, studioExt, studioFileBytes } from "@/lib/studio/store";

export const dynamic = "force-dynamic";

/** A Recording Studio file, to open in the editor or play; ?download=1 saves it (Owner, switch on). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await studioGate(req, await currentStaff());
  if (g instanceof Response) return g;
  const id = Number((await ctx.params).id);
  const f = await getStudioFile(id);
  const data = f && !f.deletedAt ? await studioFileBytes(id) : null;
  if (!f || !data) return new Response("Not found", { status: 404 });
  const download = new URL(req.url).searchParams.get("download") === "1";
  if (download) await (await import("@/lib/export-audit")).logExport(g.userId, "studio_file", { id, name: f.name });
  return new Response(new Uint8Array(data), { headers: audioHeaders(f.contentType, data.length, download ? `${f.name}.${studioExt(f.contentType)}` : null) });
}
