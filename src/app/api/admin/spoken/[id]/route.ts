import { eq } from "drizzle-orm";
import { isDbId } from "@/lib/db-id";
import { db, schema } from "@/lib/db";
import { currentStaff } from "@/lib/auth";
import { canAny } from "@/lib/staff-perms";
import { fetchRecordingAudio } from "@/lib/voicemail";

export const dynamic = "force-dynamic";

/** Play a caller's spoken answer (speech to text) from the order page. Owner and Secretary; audio fetched from Twilio. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const staff = await currentStaff();
  if (!staff) return new Response("Unauthorized", { status: 401 });
  if (staff.role === "delivery") return new Response("Forbidden", { status: 403 });
  // deep check A-03 (Dec 3, 2026): also the tick for the screen this belongs to (Staff > Roles)
  if (!(await canAny(staff, ["/admin/orders"]))) return new Response("Forbidden", { status: 403 });
  const id = Number((await ctx.params).id);
  const [a] = isDbId(id) /* S36 */ ? await db.select().from(schema.spokenAnswers).where(eq(schema.spokenAnswers.id, id)).limit(1) : [];
  if (!a?.recordingUrl) return new Response("Not found", { status: 404 });
  const audio = await fetchRecordingAudio({ recordingUrl: a.recordingUrl });
  if (!audio?.body) return new Response("Recording unavailable", { status: 502 });
  return new Response(audio.body, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, no-store" } });
}
