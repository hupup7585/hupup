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

/** New plan WF-13-8: the Owner resets someone's two-step sign-in (a lost phone); they set it up again next sign-in. */
export async function resetTwoStepAction(form: FormData) {
  const me = await requireOwner("/admin/staff");
  const ok = await (await import("@/lib/two-step")).resetTwoStep(Number(form.get("userId")), me.userId ?? null);
  revalidatePath("/admin/staff");
  redirect(`/admin/staff?access=${encodeURIComponent(ok ? "Two-step sign-in reset. They set it up again at their next sign-in." : "Staff member not found.")}`);
}
