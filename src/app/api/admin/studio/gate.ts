import type { currentStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { studioOn } from "@/lib/studio/store";

/** Recording Studio downloads: the Owner only, and only while the switch recordingStudio is on. */
/** `staff` is the route's own currentStaff() (each route checks the sign-in itself). */
export async function studioGate(req: Request, staff: Awaited<ReturnType<typeof currentStaff>>): Promise<{ userId: number | null } | Response> {
  const reauth = staff ? await (await import("@/lib/reauth")).reauthRedirect(staff, req) : null;
  if (reauth) return reauth;
  if (!staff) return new Response("Unauthorized", { status: 401 });
  if (staff.role !== "owner") return new Response("Forbidden: the Recording Studio is for the Owner", { status: 403 });
  if (!studioOn((await getSettings()) as unknown as Record<string, unknown>)) return new Response("Not found", { status: 404 });
  return { userId: staff.userId };
}

export const audioHeaders = (contentType: string, length: number, download: string | null) => ({
  "Content-Type": contentType,
  "Content-Length": String(length),
  "Cache-Control": "private, no-store",
  ...(download ? { "Content-Disposition": `attachment; filename="${download.replace(/[^\w .()-]+/g, "_")}"` } : {}),
});
