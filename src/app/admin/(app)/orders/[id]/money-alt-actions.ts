"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { isDbId } from "@/lib/db-id";
import { getSettings } from "@/lib/settings";
import * as alt from "@/lib/money-alternatives";

/** Payments decisions Y43, Y45, Y46: the order page's buttons. Each checks its own switch and who may use it. */
type Result = { ok: boolean; message: string };
const settings = async () => (await getSettings()) as unknown as Record<string, unknown>;
const cents = (v: string) => {
  const t = String(v ?? "").replace(/[$,\s]/g, "");
  return /^\d{1,7}(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : null;
};

/** Y45: change the recorded payment method (no money moves). Owner and Secretary; Owner only when that switch is on. */
export async function changePaymentMethodAction(orderId: number, method: string, reason: string): Promise<Result> {
  const staff = await requireAdmin();
  if (!isDbId(orderId)) return { ok: false, message: "Order not found" };
  if (!alt.payMethodChangeAllowed(await settings(), staff.role)) return { ok: false, message: "Only the Owner can change a payment method." };
  const r = await alt.changePaymentMethod(orderId, String(method ?? ""), reason, { userId: staff.userId ?? null, name: staff.name || staff.role, role: staff.role });
  if (r.ok) revalidatePath("/admin", "layout");
  return r;
}

/** Y46: the Secretary's correction, saved as a request for the Owner (only while that switch is on). */
export async function requestCorrectionAction(orderId: number, amount: string, reason: string, shownPaidCents?: number): Promise<Result> {
  const staff = await requireAdmin();
  if (!isDbId(orderId)) return { ok: false, message: "Order not found" };
  if (!alt.secretaryMayAskCorrection(await settings(), staff.role)) return { ok: false, message: "Only the Owner can correct a payment amount." };
  const c = cents(amount);
  if (c === null) return { ok: false, message: "Enter the right amount paid, like 22.47 (0 is allowed)." };
  const shown = Number.isInteger(shownPaidCents) && Number(shownPaidCents) >= 0 ? Number(shownPaidCents) : undefined;
  const r = await alt.requestCorrection(orderId, c, reason, { userId: staff.userId ?? null, name: staff.name || "Secretary" }, shown);
  if (r.ok) revalidatePath("/admin", "layout");
  return r;
}

/** Y46: the Owner approves or declines a Secretary's correction. */
export async function decideCorrectionAction(orderId: number, requestId: number, approve: boolean): Promise<Result> {
  const staff = await requireAdmin();
  if (!isDbId(orderId) || !isDbId(requestId)) return { ok: false, message: "Order not found" };
  if (staff.role !== "owner") return { ok: false, message: "Only the Owner can approve a payment correction." };
  const r = await alt.decideCorrection(orderId, requestId, Boolean(approve), { userId: staff.userId ?? null, name: staff.name || "Owner" });
  revalidatePath("/admin", "layout");
  return r;
}
