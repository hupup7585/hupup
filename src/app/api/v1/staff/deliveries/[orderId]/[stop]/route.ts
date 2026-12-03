import { isDbId } from "@/lib/db-id";
import { auditCall, bad, idempotent, ok, staffRoute, staleChange } from "@/lib/api-v1";

export const dynamic = "force-dynamic";

/** The stop steps a staff app may send: the Deliveries screen's buttons (the WF-8-7 extra steps only while that switch is on). */
const STAGES = ["out_for_delivery", "delivered", "out_for_pickup", "picked_up", "problem", "accepted", "loaded", "arrived", "returned", "inspected"] as const;
type ApiStage = (typeof STAGES)[number];

/**
 * New plan WF-8 / ED-1: PATCH /api/v1/staff/deliveries/{orderId}/{stop} with { "stage": "...", "note": "..." }. Marks
 * one step of a delivery or pickup stop through the Deliveries screen's own logic (src/lib/delivery-stop-steps.ts):
 * the same checks (a Delivery login only on its own stops, the photo and signature rules, tax exempt certificate, the
 * days ahead, the balance due choice, the order status rules) and the same Activity log row. Plus one Activity log row
 * for the call itself (api_v1.delivery_stage), refused or not. Never charges, refunds, voids or deletes anything.
 */
const handler = staffRoute<{ orderId: string; stop: string }>("deliveries:write", async (c, req, p) => {
  const orderId = Number(p.orderId);
  if (!isDbId(orderId)) return bad("order not found", 404);
  if (p.stop !== "delivery" && p.stop !== "pickup") return bad("stop must be delivery or pickup", 404);
  const stop = p.stop;
  let body: { stage?: unknown; note?: unknown; baseUpdatedAt?: unknown };
  const text = await req.text();
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    return bad("send JSON with a stage");
  }
  // Main proof ED-25 (apiOfflineSyncOn, Off = ignored): a resent change is done once; an office change made after the
  // phone last saw the order is never overwritten
  return idempotent(c, req, `PATCH deliveries/${orderId}/${stop}`, text, async () => {
  const stale = await staleChange(orderId, body?.baseUpdatedAt);
  if (stale) return stale;
  const stage = String(body?.stage ?? "") as ApiStage;
  if (!STAGES.includes(stage)) return bad(`stage must be one of: ${STAGES.join(", ")}`);
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 1000) || undefined : undefined;
  const { setStopStage } = await import("@/lib/services/deliveries");
  const r = await setStopStage({ userId: c.staff.userId, role: c.staff.role, name: c.staff.name }, orderId, stop, stage, note);
  await auditCall(c, "delivery_stage", { type: "order", id: String(orderId) }, { stop, stage, ok: r.ok, note: note ?? null });
  if (r.ok) {
    try {
      (await import("next/cache")).revalidatePath("/admin/deliveries");
    } catch {}
  }
  return r.ok ? ok({ ok: true, message: r.message }) : Response.json({ ok: false, error: r.message }, { status: 409, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  });
});

export async function PATCH(req: Request, ctx: { params: Promise<{ orderId: string; stop: string }> }) {
  return handler(req, ctx);
}
