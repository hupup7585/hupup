import { eq } from "drizzle-orm";
import { isDbId } from "@/lib/db-id";
import { db, schema } from "@/lib/db";
import { currentStaff } from "@/lib/auth";
import { canAny } from "@/lib/staff-perms";
import { fetchRecordingAudio } from "@/lib/voicemail";
import { canSeeVoicemail } from "@/lib/vm-privacy";

export const dynamic = "force-dynamic";

/** Play or download a voicemail (Owner and Secretary). The audio is fetched from Twilio on the server. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const staff = await currentStaff();
  if (!staff) return new Response("Unauthorized", { status: 401 });
  if (staff.role === "delivery") return new Response("Forbidden", { status: 403 });
  // deep check A-03 (Dec 3, 2026): also the tick for the screen this belongs to (Staff > Roles)
  if (!(await canAny(staff, ["/admin/voicemail"]))) return new Response("Forbidden", { status: 403 });
  const id = Number((await ctx.params).id);
  const [v] = isDbId(id) /* S36 */ ? await db.select().from(schema.voicemails).where(eq(schema.voicemails.id, id)).limit(1) : [];
  // Deleted messages are hidden, not gone: only the Owner can still play them, until deleted for good
  if (!v || v.purgedAt || (v.deletedAt && staff.role !== "owner")) return new Response("Not found", { status: 404 });
  // M64 (Abraham, Nov 27, 2026): the Owner's personal box is Owner only: play and download too
  if (!(await canSeeVoicemail(staff, v))) return new Response("Not found", { status: 404 });
  const audio = await fetchRecordingAudio(v);
  if (!audio?.body) return new Response("Recording unavailable", { status: 502 });
  const download = new URL(req.url).searchParams.has("download");
  // the New York date and time of the message (deep check 0600 M36), e.g. 2026-11-29-21-05
  const ny = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(v.createdAt).map((p) => [p.type, p.value]));
  const stamp = `${ny.year}-${ny.month}-${ny.day}-${ny.hour}-${ny.minute}`;
  return new Response(audio.body, {
    headers: {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "private, no-store",
      ...(download ? { "Content-Disposition": `attachment; filename="voicemail-${stamp}-${(v.fromNumber || "unknown").replace(/\D/g, "")}.mp3"` } : {}),
    },
  });
}
