"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { msgQuery } from "@/lib/url-message";

/** Q23: Settings > Payments > Saved Card Charges. Owner only. */
const BACK = "/admin/owner-settings/saved-card";

export async function savedCardSwitchAction(f: FormData) {
  const owner = await requireOwner("/admin/owner-settings/saved-card");
  const on = f.get("on") === "1";
  const { setSavedCardOn } = await import("@/lib/saved-card");
  const r = await setSavedCardOn(on, owner.userId);
  revalidatePath(BACK);
  if ("error" in r) redirect(`${BACK}?${msgQuery(`Not changed: ${r.error}`, "err")}`);
  redirect(`${BACK}?${msgQuery(on ? "Saved card charges are On." : "Saved card charges are Off.", "ok")}`);
}

/** Edit Order: the Owner confirms one charge of the exact amount shown to the booking's saved card. */
export async function chargeSavedCardAction(orderId: number, cents: number): Promise<{ ok: boolean; message: string }> {
  const { isDbId } = await import("@/lib/db-id");
  if (!isDbId(orderId) || !Number.isInteger(cents)) return { ok: false, message: "Order not found." };
  // Books deep check B-21 (Dec 3, 2026): the Owner, or someone the Owner allowed (Staff > Roles: Money and charges)
  const { requireAdmin } = await import("@/lib/auth");
  const me = await requireAdmin();
  if (!(await (await import("@/lib/staff-perms")).can(me, "action:charge"))) return { ok: false, message: "Only the Owner, or someone the Owner allowed (Staff > Roles: Money and charges), can charge a card." };
  const { chargeSavedCard } = await import("@/lib/saved-card");
  const r = await chargeSavedCard(orderId, cents, me.userId);
  revalidatePath("/admin", "layout");
  return r;
}
