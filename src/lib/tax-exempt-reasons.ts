import { sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Main proof 3 (Dec 3, 2026; checklist A181): why an order is tax exempt, from the Owner's list (taxExemptReasons, one a
 * line), for example a resale (the customer re-rents it: New York form ST-120) or an exempt organization (form
 * ST-119.1). Behind the Owner's switch taxExemptReasonsOn (Off by default = today: a tax exempt order has no reason).
 * The reason changes no amount: the order is exempt either way (the existing Tax Exempt box); it is kept for Books and
 * the accountant, shown to staff in Why This Price, and every change is in the activity log. Staff only.
 */
export const taxExemptReasonsOn = (s: Record<string, unknown> | null | undefined) => s?.taxExemptReasonsOn === true || s?.taxExemptReasonsOn === "true";

export const DEFAULT_EXEMPT_REASONS = "Exempt Organization\nResale\nGovernment Agency";

/** The Owner's reasons, one a line (repeats and blank lines left out). */
export function exemptReasons(raw: unknown): string[] {
  const seen = new Set<string>();
  return String(raw ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((t) => t.replace(/\s+/g, " ").trim())
    .filter((t) => t && t.length <= 60 && !/[<>]/.test(t) && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
}

export const checkExemptReasons = (v: string): string | null => (String(v).split("\n").some((l) => l.trim().length > 60 || /[<>]/.test(l)) ? "One reason a line, up to 60 characters, without < or >." : null);

const key = (orderId: number) => `exempt_reason:order:${orderId}`;

/** Sets (or with null clears) the reason of a tax exempt order. */
export async function setExemptReason(orderId: number, reason: string | null, userId: number | null): Promise<{ ok: true } | { ok: false; message: string }> {
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  if (!taxExemptReasonsOn(st)) return { ok: false, message: "Tax exempt reasons are off. The Owner turns them on in Settings." };
  const [o] = await db.select({ ex: schema.orders.taxExempt }).from(schema.orders).where(sql`${schema.orders.id} = ${orderId}`).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  if (reason !== null) {
    const want = reason.trim().toLowerCase();
    const hit = exemptReasons(st.taxExemptReasons ?? DEFAULT_EXEMPT_REASONS).find((r) => r.toLowerCase() === want);
    if (!hit) return { ok: false, message: "Choose a reason from the list in Settings." };
    if (!o.ex) return { ok: false, message: "Tick Tax Exempt first." };
    reason = hit;
  }
  const before = await exemptReasonOf(orderId);
  if (reason === null) await db.execute(sql`DELETE FROM app_settings WHERE key = ${key(orderId)}`);
  else await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${key(orderId)}, ${JSON.stringify(reason)}::jsonb, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`);
  await db.insert(schema.auditLog).values({ userId, action: "order.exempt_reason", entityType: "order", entityId: String(orderId), before: { reason: before }, after: { reason } });
  return { ok: true };
}

/** The reason kept for this order, or null. */
export async function exemptReasonOf(orderId: number): Promise<string | null> {
  const v = ((await db.execute(sql`SELECT value FROM app_settings WHERE key = ${key(orderId)} LIMIT 1`)).rows[0] as { value?: unknown } | undefined)?.value;
  return typeof v === "string" && v ? v : null;
}
