"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { saveSetting } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { POS_PAY_CHOICES } from "@/lib/pos-pay-choices";

/** New booking, "Payment choices" box (Owner only): a ticked choice shows on New booking; an unticked one does not. */
export async function savePosPayChoicesAction(form: FormData) {
  const owner = await requireOwner("/admin/pos");
  const on = new Set(form.getAll("choice").map(String));
  const off = POS_PAY_CHOICES.map(([k]) => k).filter((k) => !on.has(k));
  if (off.length === POS_PAY_CHOICES.length) redirect(`/admin/pos?${msgQuery("Keep at least one payment choice ticked.", "err")}`);
  await saveSetting("posPayChoicesOff", off.join("\n"), owner.userId ?? null, "New booking, payment choices");
  revalidatePath("/admin/pos");
  redirect(`/admin/pos?${msgQuery("Payment choices saved.", "ok")}`);
}
