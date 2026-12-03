"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { msgQuery } from "@/lib/url-message";

/** O-20: Owner only: save the switches that were in the code (Features page); saved in the setting codeSwitchOverrides. */
export async function saveCodeSwitchesAction(f: FormData) {
  const owner = await requireOwner("/admin/config");
  const { saveCodeSwitches } = await import("@/lib/code-switch-save");
  const r = await saveCodeSwitches(owner.userId, f).catch((e) => (console.error("code switches save failed", e), { ok: false as const, error: "something went wrong. Nothing changed." }));
  revalidatePath("/", "layout");
  revalidatePath("/admin", "layout");
  redirect(r.ok ? "/admin/config?ok=published#code-switches" : `/admin/config?${msgQuery(`Not saved: ${r.error}`, "err")}#code-switches`);
}
