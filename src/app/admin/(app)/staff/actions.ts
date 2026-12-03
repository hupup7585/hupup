"use server";

import { isDbId } from "@/lib/db-id";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { hashPassword, liftSignInLockout, requireOwner, revokeSessions } from "@/lib/auth";
import { passwordMinimum } from "@/lib/sign-in-rules";
import { db, schema } from "@/lib/db";
import { ROLES, type Role } from "@/lib/db/schema";
import { toE164 } from "@/lib/phone";

export type StaffResult = { ok: boolean; message: string };

/**
 * Roles and permissions (Abraham, Dec 1, 2026): only the Owner manages staff records, roles and permissions, unless he
 * ticks "Add and change staff", "Roles and permissions" or "Lift Sign-In Lock" for someone (Admin > Staff > Roles).
 * Someone else can never make or change an Owner account. null = not allowed.
 */
async function mayDo(key: string) {
  const s = await requireOwner("/admin/staff"); // the Staff screen itself must be ticked for them
  if (s.role === "owner") return s;
  return (await (await import("@/lib/staff-perms")).can(s, key)) ? s : null;
}
const NOT_ALLOWED = { ok: false, message: "Only the Owner, or someone the Owner allowed, can do this." };
async function isOwnerAccount(userId: number) {
  const [u] = await db.select({ role: schema.adminUsers.role }).from(schema.adminUsers).where(eq(schema.adminUsers.id, userId)).limit(1);
  return u?.role === "owner";
}

/**
 * "Can Refund" for a Secretary (refund anytime, Hark for Abraham, Nov 30, 2026, 10:50 PM ET: "the Owner, and a Secretary
 * the Owner allowed"). Owner only; starts off for every Secretary (as today: no Secretary can refund until allowed);
 * each change is in the audit log. Read by canRefund() (src/lib/refund-anytime.ts).
 */
export async function setRefundPermissionAction(userId: number, allowed: boolean): Promise<StaffResult> {
  const owner = await mayDo("action:manageRoles");
  if (!owner) return NOT_ALLOWED;
  if (owner.userId === userId) return { ok: false, message: "Your own permissions are changed by the Owner." };
  if (!Number.isInteger(userId) || userId <= 0) return { ok: false, message: "Staff member not found." };
  const [u] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, userId)).limit(1);
  if (!u) return { ok: false, message: "Staff member not found." };
  if (u.role === "owner") return { ok: false, message: "The Owner can always refund." };
  const { and } = await import("drizzle-orm");
  const [before] = await db.select().from(schema.userPermissionOverrides).where(and(eq(schema.userPermissionOverrides.userId, userId), eq(schema.userPermissionOverrides.permission, "refunds"))).limit(1);
  await db
    .insert(schema.userPermissionOverrides)
    .values({ userId, permission: "refunds", allowed: Boolean(allowed) })
    .onConflictDoUpdate({ target: [schema.userPermissionOverrides.userId, schema.userPermissionOverrides.permission], set: { allowed: Boolean(allowed) } });
  await db.insert(schema.auditLog).values({ userId: owner.userId ?? null, action: "staff.permission_changed", entityType: "admin_user", entityId: String(userId), before: { permission: "refunds", allowed: Boolean(before?.allowed) }, after: { permission: "refunds", allowed: Boolean(allowed), name: u.name } });
  revalidatePath("/admin/staff");
  return { ok: true, message: allowed ? `${u.name} can refund now.` : `${u.name} can no longer refund.` };
}

/**
 * Lift a staff member's sign-in lockout (Hark for Abraham, Dec 1, 2026): Delivery logins sign in by text code only, so
 * a driver locked out after too many wrong codes had no way in for 24 hours. Owner only; logged in the audit log.
 */
export async function liftLockoutAction(userId: number): Promise<StaffResult> {
  const owner = await mayDo("action:liftLock");
  if (!owner) return NOT_ALLOWED;
  if (!Number.isInteger(userId) || userId <= 0) return { ok: false, message: "Staff member not found." };
  if (!(await liftSignInLockout(userId, owner.userId ?? null))) return { ok: false, message: "Staff member not found." };
  revalidatePath("/admin/staff");
  return { ok: true, message: "Sign-in lock lifted. They can request a new code now." };
}

/** A sign-in username (Abraham, Nov 14, 2026): 3 to 30 letters, numbers, dots, dashes or underscores, not only numbers. */
function cleanUsername(raw: string | undefined): { value: string | null; error?: string } {
  const v = (raw ?? "").trim().toLowerCase();
  if (!v) return { value: null };
  if (!/^[a-z0-9._-]{3,30}$/.test(v) || /^\d+$/.test(v)) return { value: null, error: "A username has 3 to 30 letters or numbers (dots, dashes and underscores are fine), and not only numbers." };
  return { value: v };
}

async function usernameTaken(v: string, exceptId: number | null) {
  const { sql } = await import("drizzle-orm");
  const [u] = await db.select({ id: schema.adminUsers.id }).from(schema.adminUsers).where(sql`lower(${schema.adminUsers.username}) = ${v}`).limit(1);
  if (u && u.id !== exceptId) return true;
  const { getSettings } = await import("@/lib/settings");
  return exceptId !== -1 && (await getSettings()).ownerUsername === v;
}

/**
 * Deep check 06:00 M69 (B3 leftover): two saves at the same moment both pass the checks, and the second hits one of the
 * database's one-per-account rules (phone, username, Google account). This turns that into the usual plain message.
 */
function duplicateMessage(e: unknown): string | null {
  const x = e as { code?: string; detail?: string; constraint?: string; cause?: { code?: string; detail?: string; constraint?: string } };
  if ((x.code ?? x.cause?.code) !== "23505") return null;
  // Only the column part of "Key (username)=(google1)" and the rule's name: never the value someone typed
  const key = /Key \(([^)]*)\)/.exec(x.detail ?? x.cause?.detail ?? "")?.[1] ?? "";
  const what = `${key} ${x.constraint ?? x.cause?.constraint ?? ""}`;
  if (/google/i.test(what)) return "That Google account is already saved on another staff member.";
  if (/username/i.test(what)) return "That username is already taken.";
  return "That phone number already has an account.";
}

async function log(userId: number | null, action: string, entityId: number, after: Record<string, unknown>) {
  await db.insert(schema.auditLog).values({ userId, action, entityType: "staff", entityId: String(entityId), after });
}

/** Owner only. */
export async function createStaffAction(form: { name: string; phone: string; role: Role; email?: string; password?: string; username?: string; googleEmail?: string }): Promise<StaffResult> {
  const owner = await mayDo("action:manageStaff");
  if (!owner) return NOT_ALLOWED;
  if (owner.role !== "owner" && form.role === "owner") return { ok: false, message: "Only the Owner can add an Owner account." };
  const name = form.name.trim();
  const phone = toE164(form.phone);
  if (!name) return { ok: false, message: "Type the person's name first." };
  if (!phone) return { ok: false, message: "Type a 10-digit mobile number first, for example 845-415-7585." };
  if (!ROLES.includes(form.role)) return { ok: false, message: "Choose a role." };
  if (form.password && form.role === "delivery") return { ok: false, message: "Delivery accounts sign in with a texted code only. Leave the password empty." };
  const pwMin = await passwordMinimum(); // deep check A-29
  if (form.password && form.password.length < pwMin) return { ok: false, message: `Type a password of at least ${pwMin} characters, or leave it empty.` };
  let google: string | null = null;
  if (form.googleEmail?.trim()) {
    const { cleanGoogleEmail } = await import("@/lib/google-login");
    const g = cleanGoogleEmail(form.googleEmail);
    if (g.error) return { ok: false, message: g.error };
    google = g.value;
    // Deep check B3: a Google account already on another staff member gets a plain answer, not a database error
    if (google) {
      const { sql } = await import("drizzle-orm");
      const [dup] = await db.select({ id: schema.adminUsers.id }).from(schema.adminUsers).where(sql`lower(${schema.adminUsers.googleEmail}) = ${google}`).limit(1);
      if (dup) return { ok: false, message: "That Google account is already saved on another staff member." };
    }
  }
  const [exists] = await db.select({ id: schema.adminUsers.id }).from(schema.adminUsers).where(eq(schema.adminUsers.phone, phone)).limit(1);
  if (exists) return { ok: false, message: "That phone number already has an account." };
  const un = cleanUsername(form.username);
  if (un.error) return { ok: false, message: un.error };
  if (un.value && (await usernameTaken(un.value, null))) return { ok: false, message: "That username is already taken." };
  let passwordHash: string | null = null;
  try {
    if (form.password) passwordHash = await hashPassword(form.password);
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  // Extra check F10 (Nov 27, 2026): two clicks at once both pass the checks above; the second hits the database's
  // one-account-per-phone (or username) rule and now gets the same message instead of an error page
  let u: { id: number };
  try {
    [u] = await db
      .insert(schema.adminUsers)
      .values({ name, phone, role: form.role, email: form.email?.trim() || null, username: un.value, passwordHash, passwordSetAt: passwordHash ? new Date() : null, googleEmail: google })
      .returning({ id: schema.adminUsers.id });
  } catch (e) {
    const message = duplicateMessage(e);
    if (!message) throw e;
    return { ok: false, message };
  }
  await log(owner.userId, "staff.created", u.id, { name, role: form.role, password: Boolean(passwordHash) });
  revalidatePath("/admin/staff");
  return { ok: true, message: `Added ${name} (${form.role}).` };
}

export async function setPasswordAction(userId: number, password: string): Promise<StaffResult> {
  if (!isDbId(userId)) return { ok: false, message: "Staff member not found." }; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const owner = await mayDo("action:manageStaff");
  if (!owner) return NOT_ALLOWED;
  if (owner.role !== "owner" && (await isOwnerAccount(userId))) return { ok: false, message: "Only the Owner can change an Owner account." };
  const [u] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, userId)).limit(1);
  if (!u) return { ok: false, message: "Account not found." };
  if (u.role === "delivery") return { ok: false, message: "Delivery accounts sign in with a texted code only." };
  let hash: string;
  try {
    hash = await hashPassword(password);
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  await db.update(schema.adminUsers).set({ passwordHash: hash, passwordSetAt: new Date(), failedLogins: 0, lockedUntil: null }).where(eq(schema.adminUsers.id, userId));
  await revokeSessions(userId); // a reset signs them out everywhere
  await log(owner.userId, "staff.password_set", userId, {});
  revalidatePath("/admin/staff");
  return { ok: true, message: `Password set for ${u.name}. They were signed out everywhere.` };
}

export async function setActiveAction(userId: number, active: boolean): Promise<StaffResult> {
  if (!isDbId(userId)) return { ok: false, message: "Staff member not found." }; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const owner = await mayDo("action:manageStaff");
  if (!owner) return NOT_ALLOWED;
  if (owner.role !== "owner" && (await isOwnerAccount(userId))) return { ok: false, message: "Only the Owner can change an Owner account." };
  if (owner.userId === userId && !active) return { ok: false, message: "You can't deactivate your own account." };
  const [u] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, userId)).limit(1);
  if (!u) return { ok: false, message: "Account not found." };
  await db.update(schema.adminUsers).set({ active }).where(eq(schema.adminUsers.id, userId));
  if (!active) await revokeSessions(userId);
  await log(owner.userId, active ? "staff.reactivated" : "staff.deactivated", userId, { name: u.name });
  revalidatePath("/admin/staff");
  return { ok: true, message: active ? `${u.name} reactivated.` : `${u.name} deactivated and signed out. History is kept.` };
}

/** Owner only: set or clear a staff member's sign-in username (they can still use their phone number or email). */
export async function setUsernameAction(userId: number, username: string): Promise<StaffResult> {
  if (!isDbId(userId)) return { ok: false, message: "Staff member not found." }; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const owner = await mayDo("action:manageStaff");
  if (!owner) return NOT_ALLOWED;
  if (owner.role !== "owner" && (await isOwnerAccount(userId))) return { ok: false, message: "Only the Owner can change an Owner account." };
  const un = cleanUsername(username);
  if (un.error) return { ok: false, message: un.error };
  if (un.value && (await usernameTaken(un.value, userId))) return { ok: false, message: "That username is already taken." };
  const [u] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, userId)).limit(1);
  if (!u) return { ok: false, message: "Account not found." };
  await db.update(schema.adminUsers).set({ username: un.value }).where(eq(schema.adminUsers.id, userId));
  await log(owner.userId, "staff.username_set", userId, { username: un.value });
  revalidatePath("/admin/staff");
  return { ok: true, message: un.value ? `${u.name} can now sign in as "${un.value}".` : `Username removed for ${u.name}.` };
}

/** Owner only: the Google account that may sign in as this staff member (Abraham, Nov 16, 2026). Blank removes it. */
export async function setGoogleEmailAction(userId: number, googleEmail: string): Promise<StaffResult> {
  if (!isDbId(userId)) return { ok: false, message: "Staff member not found." }; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const owner = await mayDo("action:manageStaff");
  if (!owner) return NOT_ALLOWED;
  if (owner.role !== "owner" && (await isOwnerAccount(userId))) return { ok: false, message: "Only the Owner can change an Owner account." };
  const { cleanGoogleEmail } = await import("@/lib/google-login");
  const g = cleanGoogleEmail(googleEmail);
  if (g.error) return { ok: false, message: g.error };
  if (g.value) {
    const { sql } = await import("drizzle-orm");
    const [other] = await db.select({ id: schema.adminUsers.id }).from(schema.adminUsers).where(sql`lower(${schema.adminUsers.googleEmail}) = ${g.value}`).limit(1);
    if (other && other.id !== userId) return { ok: false, message: "That Google account is already saved on another staff member." };
  }
  try {
    await db.update(schema.adminUsers).set({ googleEmail: g.value }).where(eq(schema.adminUsers.id, userId));
  } catch (e) {
    const message = duplicateMessage(e);
    if (!message) throw e;
    return { ok: false, message };
  }
  await log(owner.userId, g.value ? "staff.google_email_set" : "staff.google_email_removed", userId, { googleEmail: g.value });
  revalidatePath("/admin/staff");
  return { ok: true, message: g.value ? "Saved. This Google account can now sign in to Admin." : "Removed. No Google account can sign in as this person." };
}

/** Owner only: the Owner's own sign-in username (the Owner has no staff row; kept in settings). */
export async function setOwnerUsernameAction(username: string): Promise<StaffResult> {
  const owner = await requireOwner("/admin/staff");
  if (owner.role !== "owner") return { ok: false, message: "Only the Owner can do this." };
  const un = cleanUsername(username);
  if (un.error) return { ok: false, message: un.error };
  if (un.value && (await usernameTaken(un.value, -1))) return { ok: false, message: "That username is already taken." };
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("ownerUsername", un.value ?? "", owner.userId);
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "owner.username_set", entityType: "staff", entityId: "owner", after: { username: un.value } });
  revalidatePath("/admin/staff");
  return { ok: true, message: un.value ? `You can now sign in as "${un.value}".` : "Your username was removed." };
}

/**
 * The simple Staff page's one Save (Abraham, Nov 26, 2026, 4:07 PM): name, mobile number, role, username, an
 * optional new password and an optional Google email, checked together. Every problem is said in plain words; nothing
 * is saved until all of it is right.
 */
export async function saveStaffAction(userId: number, form: { name: string; phone: string; role: Role; username: string; password: string; googleEmail: string }): Promise<StaffResult> {
  if (!isDbId(userId)) return { ok: false, message: "Staff member not found." }; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const owner = await mayDo("action:manageStaff");
  if (!owner) return NOT_ALLOWED;
  if (owner.role !== "owner" && (form.role === "owner" || (await isOwnerAccount(userId)))) return { ok: false, message: "Only the Owner can change an Owner account." };
  const [u] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, userId)).limit(1);
  if (!u) return { ok: false, message: "This account was not found. Reload the page." };
  const name = form.name.trim();
  const phone = toE164(form.phone);
  if (!name) return { ok: false, message: "Type the person's name first." };
  if (!phone) return { ok: false, message: "Type a 10-digit mobile number first, for example 845-415-7585." };
  if (!ROLES.includes(form.role)) return { ok: false, message: "Choose a role." };
  if (owner.userId === userId && form.role !== "owner") return { ok: false, message: "You cannot take away your own Owner role." };
  if (form.password && form.role === "delivery") return { ok: false, message: "Delivery accounts sign in with a texted code only. Leave the password empty." };
  const pwMin = await passwordMinimum(); // deep check A-29
  if (form.password && form.password.length < pwMin) return { ok: false, message: `Type a password of at least ${pwMin} characters, or leave it empty to keep the current one.` };
  const [other] = await db.select({ id: schema.adminUsers.id }).from(schema.adminUsers).where(eq(schema.adminUsers.phone, phone)).limit(1);
  if (other && other.id !== userId) return { ok: false, message: "That mobile number already belongs to another account." };
  const un = cleanUsername(form.username);
  if (un.error) return { ok: false, message: un.error };
  if (un.value && (await usernameTaken(un.value, userId))) return { ok: false, message: "That username is already taken. Try another one." };
  const { cleanGoogleEmail } = await import("@/lib/google-login");
  const g = form.googleEmail.trim() ? cleanGoogleEmail(form.googleEmail) : { value: null as string | null, error: undefined as string | undefined };
  if (g.error) return { ok: false, message: g.error };
  if (g.value) {
    const { sql } = await import("drizzle-orm");
    const [dup] = await db.select({ id: schema.adminUsers.id }).from(schema.adminUsers).where(sql`lower(${schema.adminUsers.googleEmail}) = ${g.value}`).limit(1);
    if (dup && dup.id !== userId) return { ok: false, message: "That Google account is already saved on another staff member." };
  }
  let passwordHash: string | undefined;
  if (form.password) {
    try {
      passwordHash = await hashPassword(form.password);
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  }
  const toDelivery = form.role === "delivery" && u.role !== "delivery";
  try {
    await db
      .update(schema.adminUsers)
      .set({
        name,
        phone,
        role: form.role,
        username: un.value,
        googleEmail: g.value,
        ...(passwordHash ? { passwordHash, passwordSetAt: new Date(), failedLogins: 0, lockedUntil: null } : {}),
        ...(toDelivery ? { passwordHash: null } : {}), // Delivery signs in with a texted code only
      })
      .where(eq(schema.adminUsers.id, userId));
  } catch (e) {
    const message = duplicateMessage(e);
    if (!message) throw e;
    return { ok: false, message };
  }
  const signOut = Boolean(passwordHash) || u.role !== form.role || u.phone !== phone;
  if (signOut) await revokeSessions(userId);
  await log(owner.userId, "staff.saved", userId, { name, role: form.role, phoneChanged: u.phone !== phone, roleChanged: u.role !== form.role, username: un.value, googleEmail: g.value, password: Boolean(passwordHash) });
  revalidatePath("/admin/staff");
  return { ok: true, message: `Saved ${name}.${signOut ? " They were signed out and sign in again with the new details." : ""}` };
}

/* ---------- Sign-ins and devices (Abraham, Nov 29, 2026, 12:14 and 12:15 AM), Owner only ---------- */

/** Sign out one sign-in from the report (that browser has to sign in again). */
export async function signOutSignInAction(form: FormData) {
  const me = await requireOwner("/admin/staff");
  if (me.role !== "owner") return;
  const id = Number(form.get("id"));
  const { isDbId } = await import("@/lib/db-id");
  if (isDbId(id)) await (await import("@/lib/known-devices")).signOutSignIn(id, me.userId);
  revalidatePath("/admin/staff");
}

/** Remove a remembered device: forgotten (no more lockout bypass) and signed out everywhere it is signed in. */
export async function removeDeviceAction(form: FormData) {
  const me = await requireOwner("/admin/staff");
  if (me.role !== "owner") return;
  const id = Number(form.get("id"));
  const { isDbId } = await import("@/lib/db-id");
  if (isDbId(id)) await (await import("@/lib/known-devices")).removeDevice(id, me.userId);
  revalidatePath("/admin/staff");
}

/** O5: sign out every sign-in of one person (the Owner's own current sign-in stays). */
export async function signOutPersonAction(form: FormData) {
  const me = await requireOwner("/admin/staff");
  if (me.role !== "owner") return;
  const id = Number(form.get("userId"));
  const { isDbId } = await import("@/lib/db-id");
  if (isDbId(id)) await (await import("@/lib/known-devices")).signOutEverywhere({ userId: id }, me.userId, me.sessionId);
  revalidatePath("/admin/staff");
}

/** O5: sign out everyone except the Owner's own current sign-in (a lost phone, a staff member leaving). */
export async function signOutEveryoneAction() {
  const me = await requireOwner("/admin/staff");
  if (me.role !== "owner") return;
  await (await import("@/lib/known-devices")).signOutEverywhere("everyone", me.userId, me.sessionId);
  revalidatePath("/admin/staff");
}

/** "Keep this device signed in" per role, and the new-device alert. */
export async function saveLoginSettingsAction(form: FormData) {
  const me = await requireOwner("/admin/staff");
  if (me.role !== "owner") return;
  const { saveSetting, getSettings } = await import("@/lib/settings");
  const before = await getSettings();
  for (const k of ["keepSignedInOwner", "keepSignedInOffice", "keepSignedInDriver", "newDeviceAlertOn"] as const) await saveSetting(k, form.get(k) === "on", me.userId);
  // Deep check Nov 29 T15: a role's switch turned off ends its kept sign-ins too (12 hours from when each started)
  const { shortenKeptSessions } = await import("@/lib/auth");
  for (const [k, role] of [["keepSignedInOwner", "owner"], ["keepSignedInOffice", "secretary"], ["keepSignedInDriver", "delivery"]] as const)
    if (before[k] && form.get(k) !== "on") await shortenKeptSessions(role);
  // Deep check A-07: own choice per role made in Staff > Roles ("same" = follow its base switch, as before)
  const kk = await import("@/lib/keep-signed-in");
  const was = kk.parseRoleKeep(before.keepSignedInRoles);
  const next: Record<number, "yes" | "no"> = {};
  for (const [k, v] of form.entries()) {
    const m = k.match(/^keepRole_(\d+)$/);
    if (m && (v === "yes" || v === "no")) next[Number(m[1])] = v;
  }
  const saved = kk.formatRoleKeep(next);
  if (saved !== String(before.keepSignedInRoles ?? "")) await saveSetting("keepSignedInRoles", saved as never, me.userId);
  const { shortenKeptSessionsOfRole } = await import("@/lib/auth");
  const roles = await db.select({ id: schema.staffRoles.id, preset: schema.staffRoles.preset }).from(schema.staffRoles);
  const st = { ...before, keepSignedInRoles: saved, keepSignedInOffice: form.get("keepSignedInOffice") === "on", keepSignedInDriver: form.get("keepSignedInDriver") === "on" };
  const old = { ...before, keepSignedInRoles: kk.formatRoleKeep(was) };
  for (const r of roles) {
    if (r.preset) continue;
    // a custom role's people are secretary or delivery underneath: if it lost "keep" for either, end its kept sign-ins
    for (const base of ["secretary", "delivery"]) if (kk.keepAllowed(old, base, r.id) && !kk.keepAllowed(st, base, r.id)) { await shortenKeptSessionsOfRole(r.id); break; }
  }
  revalidatePath("/admin/staff");
}

/** O4: clear a person's authenticator app (a lost phone); they sign in as today and can set it up again. */
export async function clearAppCodeAction(form: FormData) {
  const me = await requireOwner("/admin/staff");
  if (me.role !== "owner") return;
  const id = Number(form.get("userId"));
  const { isDbId } = await import("@/lib/db-id");
  if (isDbId(id)) await (await import("@/lib/second-step")).clearSecondStep(id, me.userId);
  revalidatePath("/admin/staff");
}
