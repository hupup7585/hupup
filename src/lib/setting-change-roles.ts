import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Who may change a setting (deep check addendum (6), Abraham, Dec 2, 2026, 10:45 PM ET). Default: the Owner only, as
 * today (nothing saved). The Owner can let chosen roles (Secretary, Delivery, or a role made in Staff > Roles) change a
 * setting on My Settings. Their change is a draft; it goes live only when the Owner publishes it, or at once when the
 * Owner gave them the "Approve settings" tick. Money settings (the Payments group), customer and phone words, the
 * option rules and this list itself always stay the Owner's alone.
 */
export const ALWAYS_OWNER_KEYS = new Set(["optionRules", "settingChangeRoles", "sensitiveSwitchGuard"]);
export const ALWAYS_OWNER_GROUPS = new Set(["Payments"]);

export type ChangeRoles = Record<string, string[]>;
const WHO = /^(secretary|delivery|role:\d{1,9})$/;

export function parseChangeRoles(raw: unknown): ChangeRoles {
  let v: unknown = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return {};
    try {
      v = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: ChangeRoles = {};
  for (const [k, list] of Object.entries(v as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const who = [...new Set(list.map(String).filter((x) => WHO.test(x)))];
    if (who.length) out[k] = who;
  }
  return out;
}

/** Can a setting ever be handed to someone other than the Owner? */
export function delegable(def: { key: string; group: string; wording: boolean; mode: string } | null): boolean {
  return Boolean(def && def.mode === "edit" && !def.wording && !ALWAYS_OWNER_KEYS.has(def.key) && !ALWAYS_OWNER_GROUPS.has(def.group));
}

/** The "who" marks this person matches: their kind (secretary or delivery) and their role from Staff > Roles. */
export async function whoMarks(s: { userId: number | null; role: string }): Promise<string[]> {
  if (!s.userId) return [];
  const [u] = await db.select({ roleId: schema.adminUsers.roleId, role: schema.adminUsers.role }).from(schema.adminUsers).where(eq(schema.adminUsers.id, s.userId)).limit(1);
  const marks: string[] = [String(u?.role ?? s.role)];
  if (u?.roleId) marks.push(`role:${u.roleId}`);
  return marks;
}

/** The settings this person may change (the Owner: every one; else only those the Owner handed to their role). */
export async function keysFor(s: { userId: number | null; role: string }, st: Record<string, unknown>): Promise<Set<string> | "all"> {
  if (s.role === "owner") return "all";
  const map = parseChangeRoles(st.settingChangeRoles);
  const marks = await whoMarks(s);
  const { configDef } = await import("@/lib/config-registry");
  const out = new Set<string>();
  for (const [k, who] of Object.entries(map)) if (who.some((w) => marks.includes(w)) && delegable(configDef(k))) out.add(k);
  return out;
}

export async function mayChange(s: { userId: number | null; role: string }, key: string, st: Record<string, unknown>): Promise<boolean> {
  const k = await keysFor(s, st);
  return k === "all" || k.has(key);
}
