"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { clearAddress } from "@/lib/email-events";

/** O47: the Owner takes an address off the email problem list (kept as a "cleared" line, nothing deleted). */
export async function clearEmailAddressAction(f: FormData) {
  const me = await requireOwner("/admin/status");
  const email = String(f.get("email") ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) return;
  await clearAddress(email, me.userId);
  revalidatePath("/admin/status");
}

/** WF-34 / CR-B143: Try Again for one held email that gave up (Owner only; switch deadLetterListOn). */
export async function retryDeadEmailAction(f: FormData) {
  const me = await requireOwner("/admin/status");
  const id = Number(f.get("id"));
  const { getSettings } = await import("@/lib/settings");
  if (me.role !== "owner" || !Number.isInteger(id) || id < 1 || ((await getSettings()) as unknown as Record<string, unknown>).deadLetterListOn !== true) return;
  await (await import("@/lib/dead-letters")).retryHeldEmail(id, { userId: me.userId });
  revalidatePath("/admin/status");
}
