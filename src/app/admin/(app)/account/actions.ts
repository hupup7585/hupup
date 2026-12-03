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

/**
 * Decided item A35 (Off): set up, confirm or remove an authenticator app for one's own sign-in. Owner and Secretary,
 * (Saved in the setting authAppSecrets, encrypted; this page is where it is edited.)
 * only while the Owner's switch (All Settings, System) is on; each step is in the Activity log.
 */
async function appGate() {
  const { requireStaff } = await import("@/lib/auth");
  const me = await requireStaff(["owner", "secretary"]);
  const aa = await import("@/lib/auth-app");
  const on = aa.authAppOn((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
  return { me, aa, on };
}
async function logApp(action: string, userId: number | null) {
  const { db, schema } = await import("@/lib/db");
  await db.insert(schema.auditLog).values({ userId, action, entityType: "admin_user", entityId: String(userId ?? "") });
}
export async function startAuthAppAction() {
  const { redirect } = await import("next/navigation");
  const { me, aa, on } = await appGate();
  if (!on || !me.userId) redirect("/admin/account");
  await aa.startAuthApp(me.userId!, me.name || me.phone);
  await logApp("account.auth_app_setup_started", me.userId);
  redirect("/admin/account?app=setup#auth-app");
}
export async function confirmAuthAppAction(f: FormData) {
  const { redirect } = await import("next/navigation");
  const { me, aa, on } = await appGate();
  if (!on || !me.userId) redirect("/admin/account");
  const ok = await aa.confirmAuthApp(me.userId!, String(f.get("code") ?? ""));
  if (ok) await logApp("account.auth_app_added", me.userId);
  redirect(`/admin/account?app=${ok ? "on" : "wrong"}#auth-app`);
}
export async function removeAuthAppAction() {
  const { redirect } = await import("next/navigation");
  const { me, aa } = await appGate();
  if (!me.userId) redirect("/admin/account");
  await aa.removeAuthApp(me.userId!, me.userId);
  await logApp("account.auth_app_removed", me.userId);
  redirect("/admin/account?app=removed#auth-app");
}
