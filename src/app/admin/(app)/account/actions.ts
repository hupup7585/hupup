"use server";

import { setOwnPassword } from "@/lib/auth";

export async function setOwnPasswordAction(_prev: { ok: boolean; message: string } | null, f: FormData) {
  const next = String(f.get("next") ?? "");
  if (next !== String(f.get("confirm") ?? "")) return { ok: false, message: "The two new passwords don't match." };
  return setOwnPassword(String(f.get("current") ?? ""), next);
}

/** "My preferred sign-in way" (Abraham, Nov 14, 2026): remembered on this device, so the sign-in page opens on it. */
export async function setSignInWayAction(f: FormData) {
  const { requireAdmin } = await import("@/lib/auth");
  const { cookies } = await import("next/headers");
  const { redirect } = await import("next/navigation");
  await requireAdmin();
  const w = String(f.get("way") ?? "");
  const way = w === "email" || w === "sms" ? w : "password";
  (await cookies()).set("hup_signin_way", way, { path: "/admin", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: false });
  redirect("/admin/account?saved=way");
}

/** Batch 4 item 14 (Abraham, Nov 25, 2026): sign out every other phone or computer; this one stays signed in. */
export async function signOutOtherDevicesAction() {
  const { currentStaff } = await import("@/lib/auth");
  const { db, schema } = await import("@/lib/db");
  const { and, eq, inArray, isNull, ne } = await import("drizzle-orm");
  const { redirect } = await import("next/navigation");
  const me = await currentStaff();
  if (!me || !me.userId) return redirect("/admin/login");
  const gone = await db.delete(schema.adminSessions).where(and(eq(schema.adminSessions.userId, me.userId), ne(schema.adminSessions.id, me.sessionId))).returning({ id: schema.adminSessions.id, tokenHash: schema.adminSessions.tokenHash });
  // Deep check Nov 29 S38: those devices show as signed out on the sign-in log too (as revokeSessions does)
  if (gone.length) await db.update(schema.signIns).set({ signedOutAt: new Date(), endReason: "revoked" }).where(and(inArray(schema.signIns.tokenHash, gone.map((g) => g.tokenHash)), isNull(schema.signIns.signedOutAt)));
  await db.insert(schema.auditLog).values({ userId: me.userId, action: "auth.signed_out_other_devices", entityType: "admin_user", entityId: String(me.userId), after: { devices: gone.length } });
  redirect(`/admin/account?others=${gone.length}#devices`);
}

/** O4: set up an authenticator app, step 1 (a new secret to add to the app). */
export async function beginAppSetupAction(): Promise<{ ok: boolean; secret?: string; link?: string; error?: string }> {
  const { currentStaff } = await import("@/lib/auth");
  const me = await currentStaff();
  if (!me?.userId || (me.role !== "owner" && me.role !== "secretary")) return { ok: false, error: "Sign in again." };
  const r = await (await import("@/lib/second-step")).beginSetup(me.userId, me.name);
  return { ok: true, ...r };
}

/** O4: step 2, the first code from the app turns it on and gives the 10 recovery codes (shown once). */
export async function confirmAppSetupAction(code: string): Promise<{ ok: boolean; error?: string; recoveryCodes?: string[] }> {
  const { currentStaff } = await import("@/lib/auth");
  const me = await currentStaff();
  if (!me?.userId || (me.role !== "owner" && me.role !== "secretary")) return { ok: false, error: "Sign in again." };
  return (await import("@/lib/second-step")).confirmSetup(me.userId, code);
}

/** O4: turn the app off for yourself; needs a code from the app (or a recovery code) so a borrowed screen cannot. */
export async function turnOffAppAction(code: string): Promise<{ ok: boolean; error?: string }> {
  const { currentStaff } = await import("@/lib/auth");
  const me = await currentStaff();
  if (!me?.userId) return { ok: false, error: "Sign in again." };
  const ss = await import("@/lib/second-step");
  if (!(await ss.codeIsRight(me.userId, code))) return { ok: false, error: "That code is not right." };
  await ss.clearSecondStep(me.userId, me.userId);
  return { ok: true };
}
