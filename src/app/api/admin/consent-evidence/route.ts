import { currentStaff } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** GET /api/admin/consent-evidence?phone=...: O38, every consent record for one number as a text file (Owner only; setting consentEvidenceExport). */
export async function GET(req: Request) {
  const staff = await currentStaff();
  if (!staff || staff.role !== "owner") return new Response("Not found", { status: 404 });
  const { getSettings } = await import("@/lib/settings");
  if (((await getSettings()) as unknown as Record<string, unknown>).consentEvidenceExport !== true) return new Response("Not found", { status: 404 });
  const { toE164 } = await import("@/lib/phone");
  const phone = toE164(new URL(req.url).searchParams.get("phone"));
  if (!phone) return new Response("Send a phone number.", { status: 400 });
  const { consentEvidence } = await import("@/lib/consent-evidence");
  const r = await consentEvidence(phone);
  const { db, schema } = await import("@/lib/db");
  await db.insert(schema.auditLog).values({ userId: staff.userId, action: "consent.evidence_downloaded", entityType: "phone", entityId: phone.slice(-4), after: { rows: r.rows } }).catch(() => null);
  return new Response(r.text, { headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": `attachment; filename="consent-${phone.slice(-4)}.txt"`, "Cache-Control": "no-store" } });
}
