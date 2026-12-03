"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";

/** New plan WF-13-6: the Owner sets or clears the last day of a staff member's access (Staff, Time-Limited Access). */
export async function setAccessEndAction(form: FormData) {
  const me = await requireOwner("/admin/staff");
  const { setAccessEnd } = await import("@/lib/staff-access");
  const r = await setAccessEnd(Number(form.get("userId")), form.get("clear") ? "" : String(form.get("lastDay") ?? ""), me.userId ?? null);
  revalidatePath("/admin/staff");
  redirect(`/admin/staff?access=${encodeURIComponent(r.message)}`);
}
