"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { MENU_NAME_MAX, cleanNames, loadMenuNames, menuGroups } from "@/lib/menu-names";

export type MenuNamesResult = { ok: boolean; message: string };

/**
 * Q54 (Abraham, Dec 1, 2026, 10:36 PM ET): rename the phone menus as the call log shows them. Owner only by default;
 * someone else only with "Rename phone menu names" ticked. Names are saved by each menu's fixed ID; a blank name goes
 * back to the plain name. Admin only: never spoken, no recording changes. Logged in Activity.
 */
export async function saveMenuNamesAction(form: FormData): Promise<MenuNamesResult> {
  const me = await requireAdmin();
  if (!(await (await import("@/lib/staff-perms")).can(me, "action:renameMenus"))) return { ok: false, message: "Only the Owner, or someone the Owner allowed, can rename the phone menus." };
  const before = await loadMenuNames();
  const raw: Record<string, string> = {};
  for (const g of menuGroups()) {
    const v = String(form.get(`name:${g.id}`) ?? "").replace(/\s+/g, " ").trim();
    if (v.length > MENU_NAME_MAX) return { ok: false, message: `"${v.slice(0, 20)}…" is too long: at most ${MENU_NAME_MAX} characters.` };
    if (v && v !== g.name) raw[g.id] = v;
  }
  const next = cleanNames(raw);
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("phoneMenuNames", JSON.stringify(next), me.userId);
  await db.insert(schema.auditLog).values({ userId: me.userId, action: "phone.menu_names_saved", entityType: "setting", entityId: "phoneMenuNames", before, after: next });
  revalidatePath("/admin/calls");
  revalidatePath("/admin/phone/menu-names");
  return { ok: true, message: "Saved. The call log shows the new names on every call." };
}
