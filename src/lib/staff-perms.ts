import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { Role } from "@/lib/db/schema";
import { PRESET_PERMS, effective, homeFrom, isPerm, ownerOnlyBefore, sectionFor } from "@/lib/permissions";

/**
 * Who can see and do what (Abraham, Dec 1, 2026, 10:31 PM ET): the Owner everything; anyone else their role's ticks
 * (Admin > Staff > Roles) with their own changes on top. See src/lib/permissions.ts.
 */
export type StaffLike = { userId: number | null; role: Role };

export async function rolePerms(roleId: number | null, base: Role): Promise<string[]> {
  if (roleId) {
    const [r] = await db.select({ perms: schema.staffRoles.perms }).from(schema.staffRoles).where(eq(schema.staffRoles.id, roleId)).limit(1);
    if (r) return r.perms ?? [];
  }
  // no role chosen: the preset of the same kind (as saved by the Owner, else as it started)
  if (base === "owner") return [];
  const [p] = await db.select({ perms: schema.staffRoles.perms }).from(schema.staffRoles).where(eq(schema.staffRoles.preset, base)).limit(1);
  return p?.perms ?? PRESET_PERMS[base];
}

/** Everything this person may see and do (the Owner: null = everything). */
export async function permsFor(s: StaffLike): Promise<Set<string> | null> {
  if (s.role === "owner") return null;
  if (!s.userId) return new Set();
  // the saved kind (not the working role) picks the preset when no role is chosen
  const [u] = await db.select({ roleId: schema.adminUsers.roleId, role: schema.adminUsers.role }).from(schema.adminUsers).where(eq(schema.adminUsers.id, s.userId)).limit(1);
  if (u?.role === "owner") return null;
  const overrides = await db.select({ permission: schema.userPermissionOverrides.permission, allowed: schema.userPermissionOverrides.allowed }).from(schema.userPermissionOverrides).where(eq(schema.userPermissionOverrides.userId, s.userId));
  return effective(await rolePerms(u?.roleId ?? null, u?.role ?? s.role), overrides);
}

/** Can this person see or do this (a section's address or an "action:" key)? The Owner always can. */
export async function can(s: StaffLike, key: string): Promise<boolean> {
  if (s.role === "owner") return true;
  if (!isPerm(key)) return false;
  return Boolean((await permsFor(s))?.has(key));
}

/** The side menu for this person: null = the Owner (everything), else the sections they can open. */
export async function allowedSections(s: StaffLike): Promise<string[] | null> {
  const p = await permsFor(s);
  return p ? [...p].filter((k) => k.startsWith("/admin")) : null;
}

export async function homeOf(s: StaffLike): Promise<string> {
  const p = await permsFor(s);
  return p ? homeFrom(p, s.role) : "/admin";
}

/**
 * The page gate (auth.ts): for a person who is not the Owner, may they open this Admin address? null = not a section
 * (sign-in, My account, the API): the older role rules decide.
 */
export async function pathAllowed(s: StaffLike, path: string | null, ownerPage: boolean): Promise<boolean | null> {
  if (s.role === "owner" || !path) return null;
  const sec = sectionFor(path);
  if (!sec) return null;
  const ok = await can(s, sec);
  // Payments decision Y48 (Off to start = today): "Secretary may send invoices" opens Books > Invoices and an invoice's
  // own page to the Secretary (the Books pages themselves still check what she may do there)
  if (!ok && !ownerPage && s.role === "secretary" && sec === "/admin/bookkeeping" && /^\/admin\/bookkeeping(\/invoice\/\d+)?\/?(\?.*)?$/.test(path)) {
    const { getSettings } = await import("@/lib/settings");
    if ((await import("@/lib/money-alternatives")).secretaryMaySendInvoices((await getSettings()) as unknown as Record<string, unknown>, s.role)) return true;
  }
  // an Owner-only page (requireOwner) opens for someone else only in a section that was the Owner's alone and that the
  // Owner ticked for them; Owner-only buttons inside shared sections (like editing Equipment units) stay the Owner's
  if (ownerPage) return ok && ownerOnlyBefore(sec);
  return ok;
}

/** The roles, presets first. */
export async function listRoles() {
  return db.select().from(schema.staffRoles).orderBy(asc(schema.staffRoles.id));
}
