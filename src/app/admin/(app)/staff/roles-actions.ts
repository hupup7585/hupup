"use server";

import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { isDbId } from "@/lib/db-id";
import { PRESET_PERMS, ROLE_TEMPLATES, baseFor, isPerm } from "@/lib/permissions";

/**
 * Roles and permissions (Abraham, Dec 1, 2026, 10:31 PM ET), Admin > Staff > Roles: the Owner creates, renames and
 * removes roles (any name), ticks what each role can see and do, chooses each person's role, and gives or takes away
 * single items per person. Only the Owner, unless he ticks "Roles and permissions" (roles, ticks, per-person changes)
 * or "Add and change staff" (email, phone, username, PIN) for someone. Every change is in the activity log.
 */
export type RoleResult = { ok: boolean; message: string };
const NOT_ALLOWED: RoleResult = { ok: false, message: "Only the Owner, or someone the Owner allowed, can do this." };
const NAME_MAX = 40;

async function mayDo(key: string) {
  const s = await requireOwner("/admin/staff");
  const ok = s.role === "owner" || (await (await import("@/lib/staff-perms")).can(s, key));
  if (!ok) return null;
  // new plan EA-3 (reauthOn, Off): role and staff changes need the password again when the last proof is too old
  const ra = await (await import("@/lib/reauth")).reauthRefusal(s, "/admin/staff");
  if (ra) return { reauth: ra };
  return s;
}

async function log(userId: number | null, action: string, entityId: string | number, before: unknown, after: unknown) {
  await db.insert(schema.auditLog).values({ userId, action, entityType: "staff_role", entityId: String(entityId), before: before as never, after: after as never });
}

function cleanName(raw: string): string | null {
  const n = String(raw ?? "").replace(/\s+/g, " ").trim();
  return n && n.length <= NAME_MAX ? n : null;
}

async function nameTaken(name: string, exceptId: number | null) {
  const [r] = await db.select({ id: schema.staffRoles.id }).from(schema.staffRoles).where(sql`lower(${schema.staffRoles.name}) = ${name.toLowerCase()}`).limit(1);
  return Boolean(r && r.id !== exceptId);
}

const done = (message: string): RoleResult => {
  revalidatePath("/admin/staff");
  return { ok: true, message };
};

/** A new role with any name; it starts with the ticks of Secretary, Delivery, a ready-made Manager or Bookkeeping start (WF-13-2/4), or nothing. */
export async function createRoleAction(name: string, startFrom: "secretary" | "delivery" | "manager" | "bookkeeping" | "none"): Promise<RoleResult> {
  const me = await mayDo("action:manageRoles");
  if (!me || "reauth" in me) return me ? { ok: false, message: me.reauth } : NOT_ALLOWED;
  const n = cleanName(name);
  if (!n) return { ok: false, message: `Type a role name (up to ${NAME_MAX} characters).` };
  if (/^owner$/i.test(n)) return { ok: false, message: "Owner is not a role: the Owner can always do everything." };
  if (await nameTaken(n, null)) return { ok: false, message: "A role with this name already exists." };
  let perms: string[] = [];
  if (startFrom === "secretary" || startFrom === "delivery") {
    const [p] = await db.select({ perms: schema.staffRoles.perms }).from(schema.staffRoles).where(eq(schema.staffRoles.preset, startFrom)).limit(1);
    perms = p?.perms ?? PRESET_PERMS[startFrom];
  } else if (startFrom === "manager" || startFrom === "bookkeeping") {
    perms = [...new Set(ROLE_TEMPLATES[startFrom].perms)].filter(isPerm);
  }
  const [r] = await db.insert(schema.staffRoles).values({ name: n, perms }).returning({ id: schema.staffRoles.id });
  await log(me.userId, "role.created", r.id, null, { name: n, perms });
  return done(`Role "${n}" added. Tick what it can see and do, then save.`);
}

export async function renameRoleAction(roleId: number, name: string): Promise<RoleResult> {
  const me = await mayDo("action:manageRoles");
  if (!me || "reauth" in me) return me ? { ok: false, message: me.reauth } : NOT_ALLOWED;
  if (!isDbId(roleId)) return { ok: false, message: "Role not found." };
  const n = cleanName(name);
  if (!n) return { ok: false, message: `Type a role name (up to ${NAME_MAX} characters).` };
  if (/^owner$/i.test(n)) return { ok: false, message: "Owner is not a role: the Owner can always do everything." };
  const [r] = await db.select().from(schema.staffRoles).where(eq(schema.staffRoles.id, roleId)).limit(1);
  if (!r) return { ok: false, message: "Role not found." };
  if (await nameTaken(n, roleId)) return { ok: false, message: "A role with this name already exists." };
  await db.update(schema.staffRoles).set({ name: n, updatedAt: new Date() }).where(eq(schema.staffRoles.id, roleId));
  await log(me.userId, "role.renamed", roleId, { name: r.name }, { name: n });
  return done(`Renamed to "${n}".`);
}

/** A role the Owner made can be removed; its people go back to the preset of their kind. The two presets stay. */
export async function removeRoleAction(roleId: number): Promise<RoleResult> {
  const me = await mayDo("action:manageRoles");
  if (!me || "reauth" in me) return me ? { ok: false, message: me.reauth } : NOT_ALLOWED;
  if (!isDbId(roleId)) return { ok: false, message: "Role not found." };
  const [r] = await db.select().from(schema.staffRoles).where(eq(schema.staffRoles.id, roleId)).limit(1);
  if (!r) return { ok: false, message: "Role not found." };
  if (r.preset) return { ok: false, message: "This preset role stays. You can rename it and change its ticks." };
  const people = await db.update(schema.adminUsers).set({ roleId: null }).where(eq(schema.adminUsers.roleId, roleId)).returning({ id: schema.adminUsers.id });
  await db.delete(schema.staffRoles).where(eq(schema.staffRoles.id, roleId));
  await log(me.userId, "role.removed", roleId, { name: r.name, perms: r.perms }, { people: people.map((p) => p.id) });
  return done(`Role "${r.name}" removed.${people.length ? ` ${people.length} ${people.length === 1 ? "person goes" : "people go"} back to the preset role of their kind.` : ""}`);
}

/** Save a role's ticks (screens and actions). */
export async function saveRolePermsAction(roleId: number, perms: string[]): Promise<RoleResult> {
  const me = await mayDo("action:manageRoles");
  if (!me || "reauth" in me) return me ? { ok: false, message: me.reauth } : NOT_ALLOWED;
  if (!isDbId(roleId)) return { ok: false, message: "Role not found." };
  const [r] = await db.select().from(schema.staffRoles).where(eq(schema.staffRoles.id, roleId)).limit(1);
  if (!r) return { ok: false, message: "Role not found." };
  const clean = [...new Set((perms ?? []).map(String).filter(isPerm))];
  await db.update(schema.staffRoles).set({ perms: clean, updatedAt: new Date() }).where(eq(schema.staffRoles.id, roleId));
  await log(me.userId, "role.permissions_changed", roleId, { name: r.name, perms: r.perms }, { name: r.name, perms: clean });
  return done(`Saved what "${r.name}" can see and do.`);
}

/** Choose a person's role (never the Owner's own account; the Owner can always do everything). */
export async function setPersonRoleAction(userId: number, roleId: number): Promise<RoleResult> {
  const me = await mayDo("action:manageRoles");
  if (!me || "reauth" in me) return me ? { ok: false, message: me.reauth } : NOT_ALLOWED;
  if (!isDbId(userId) || !isDbId(roleId)) return { ok: false, message: "Not found. Reload the page." };
  if (me.userId === userId && me.role !== "owner") return { ok: false, message: "Your own role is changed by the Owner." };
  const [u] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, userId)).limit(1);
  const [r] = await db.select().from(schema.staffRoles).where(eq(schema.staffRoles.id, roleId)).limit(1);
  if (!u || !r) return { ok: false, message: "Not found. Reload the page." };
  if (u.role === "owner") return { ok: false, message: "The Owner can always do everything." };
  // the kind the rest of Admin reads: a preset is its own kind; another role works like Secretary or Delivery
  const kind = (r.preset as "secretary" | "delivery" | null) ?? baseFor(r.perms ?? []);
  await db.update(schema.adminUsers).set({ roleId, role: kind }).where(eq(schema.adminUsers.id, userId));
  if (kind !== u.role) await (await import("@/lib/auth")).revokeSessions(userId);
  await log(me.userId, "staff.role_set", userId, { roleId: u.roleId, kind: u.role }, { roleId, role: r.name, kind, name: u.name });
  return done(`${u.name} now has the role "${r.name}".`);
}

/** One person's own change on top of their role: "role" (as the role says), "allow" or "deny". */
export async function setPersonOverrideAction(userId: number, key: string, value: "role" | "allow" | "deny"): Promise<RoleResult> {
  const me = await mayDo("action:manageRoles");
  if (!me || "reauth" in me) return me ? { ok: false, message: me.reauth } : NOT_ALLOWED;
  if (!isDbId(userId) || !isPerm(key) || !["role", "allow", "deny"].includes(value)) return { ok: false, message: "Not found. Reload the page." };
  if (me.userId === userId && me.role !== "owner") return { ok: false, message: "Your own permissions are changed by the Owner." };
  const [u] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, userId)).limit(1);
  if (!u) return { ok: false, message: "Staff member not found." };
  if (u.role === "owner") return { ok: false, message: "The Owner can always do everything." };
  const where = and(eq(schema.userPermissionOverrides.userId, userId), eq(schema.userPermissionOverrides.permission, key));
  const [before] = await db.select().from(schema.userPermissionOverrides).where(where).limit(1);
  if (value === "role") await db.delete(schema.userPermissionOverrides).where(where);
  else
    await db
      .insert(schema.userPermissionOverrides)
      .values({ userId, permission: key, allowed: value === "allow" })
      .onConflictDoUpdate({ target: [schema.userPermissionOverrides.userId, schema.userPermissionOverrides.permission], set: { allowed: value === "allow" } });
  await log(me.userId, "staff.permission_changed", userId, { permission: key, allowed: before ? before.allowed : "role" }, { permission: key, allowed: value === "role" ? "role" : value === "allow", name: u.name });
  return done("Saved.");
}

/** A staff record's email and PIN (phone and username are on the same record's Save). A blank PIN keeps the old one. */
export async function saveStaffContactAction(userId: number, email: string, pin: string, clearPin = false): Promise<RoleResult> {
  const me = await mayDo("action:manageStaff");
  if (!me || "reauth" in me) return me ? { ok: false, message: me.reauth } : NOT_ALLOWED;
  if (!isDbId(userId)) return { ok: false, message: "Staff member not found." };
  const [u] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, userId)).limit(1);
  if (!u) return { ok: false, message: "Staff member not found." };
  if (u.role === "owner" && me.role !== "owner") return { ok: false, message: "Only the Owner can change an Owner account." };
  const e = String(email ?? "").trim().toLowerCase();
  if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return { ok: false, message: "Type a full email address, or leave it empty." };
  const p = String(pin ?? "").trim();
  if (p && !/^\d{4,8}$/.test(p)) return { ok: false, message: "A PIN has 4 to 8 digits." };
  const pinHash = p ? await bcrypt.hash(p, 10) : clearPin ? null : undefined;
  await db
    .update(schema.adminUsers)
    .set({ email: e || null, ...(pinHash !== undefined ? { pinHash } : {}) })
    .where(eq(schema.adminUsers.id, userId));
  await log(me.userId, "staff.contact_saved", userId, { email: u.email, pin: Boolean(u.pinHash) }, { email: e || null, pin: pinHash === undefined ? Boolean(u.pinHash) : Boolean(pinHash), name: u.name });
  return done(`Saved ${u.name}'s email${p ? " and PIN" : clearPin ? " and removed the PIN" : ""}.`);
}
