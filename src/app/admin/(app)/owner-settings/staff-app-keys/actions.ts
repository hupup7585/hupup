"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";

const PATH = "/admin/owner-settings/staff-app-keys";

export type StaffKeyResult = { ok: boolean; message: string; key?: string };

/** The Owner himself only (never a tick for someone else): staff keys open the staff contract /api/v1/staff. */
async function ownerOnly() {
  const me = await requireOwner(PATH);
  if (me.role !== "owner") redirect("/admin");
  return me;
}

/** New plan WF-8: make a key for one staff member. The key is returned once, to show on the page; only its hash is kept. */
export async function createStaffKeyAction(input: { userId: number; label: string; kind: string; scopes: string[] }): Promise<StaffKeyResult> {
  const me = await ownerOnly();
  const r = await (await import("@/lib/api-v1")).createStaffKey(input, me.userId ?? null);
  if (!r.ok) return { ok: false, message: r.message };
  revalidatePath(PATH);
  return { ok: true, message: "Key made. Copy it now: it is shown only this once.", key: r.key };
}

/** New plan WF-8: revoke a key at once (it stays on the list as Revoked; nothing is deleted). */
export async function revokeStaffKeyAction(id: number): Promise<StaffKeyResult> {
  const me = await ownerOnly();
  if (!Number.isInteger(id) || id < 1) return { ok: false, message: "Key not found." };
  const done = await (await import("@/lib/api-v1")).revokeStaffKey(id, me.userId ?? null);
  revalidatePath(PATH);
  return done ? { ok: true, message: "Key revoked. It stopped working at once." } : { ok: false, message: "That key was already revoked." };
}
