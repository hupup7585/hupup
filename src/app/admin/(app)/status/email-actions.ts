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
