"use server";

import { requireStaff } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { BRIDGE_REASON, bridgeCall, mayClickToCall } from "@/lib/click-to-call";
import { getSettings } from "@/lib/settings";
import { usPhone } from "@/lib/phone";

/**
 * New plan F8 (Dec 3, 2026): click-to-call. The Owner role (a costs-money feature, so not a delegated approver), and
 * the secretary only when Settings "Click-to-Call: Who May Call" says so (A32). Off unless Settings "Click-to-Call" is
 * on. Every attempt is written to the history.
 */
export async function clickToCallAction(_prev: { ok?: boolean; message?: string } | null, form: FormData): Promise<{ ok?: boolean; message?: string }> {
  const me = await requireStaff(["owner", "secretary"]);
  if (!mayClickToCall((await getSettings()) as unknown as Record<string, unknown>, me.role)) return { ok: false, message: "Only the Owner can place calls from Admin (Settings, Click-to-Call: Who May Call)." };
  const staffPhone = String(form.get("staffPhone") ?? "").trim();
  const customerPhone = String(form.get("customerPhone") ?? "").trim();
  const r = await bridgeCall({ staffPhone, customerPhone });
  await db.insert(schema.auditLog).values({
    userId: me.userId ?? null,
    action: r.ok ? "phone.click_to_call" : "phone.click_to_call_refused",
    entityType: "call",
    entityId: r.ok ? r.sid : "none",
    before: null,
    after: { staff: usPhone(staffPhone), customer: usPhone(customerPhone), result: r.ok ? "placed" : r.reason },
  });
  return r.ok ? { ok: true, message: "Calling your phone now. Answer it, and the customer's phone will ring." } : { ok: false, message: BRIDGE_REASON[r.reason] };
}
