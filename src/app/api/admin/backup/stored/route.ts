import { currentStaff } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { storedBackups, validStoredName } from "@/lib/backup-store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** O-15 / O-16: Owner only: download a backup kept in storage (the weekly email links here). */
export async function GET(req: Request) {
  const staff = await currentStaff();
  if (!staff) return new Response("Unauthorized", { status: 401 });
  if (staff.role !== "owner") return new Response("Forbidden: backups are owner-only", { status: 403 });
  const name = new URL(req.url).searchParams.get("name") ?? "";
  if (!validStoredName(name)) return new Response("Not found", { status: 404 });
  const b = (await storedBackups()).find((x) => x.name === name);
  if (!b) return new Response("Not found", { status: 404 });
  const { r2Get } = await import("@/lib/r2");
  const r = await r2Get(b.key);
  if (!r.ok) return new Response("Not found", { status: 404 });
  await db.insert(schema.auditLog).values({ userId: staff.userId, action: "backup.stored_downloaded", entityType: "backup", entityId: name });
  return new Response(r.body, { headers: { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
}
