"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { msgQuery } from "@/lib/url-message";

/** Deep check addendum: Owner only: save where, when and who for the Other switches (setting settingScopes). */
export async function saveScopesAction(f: FormData) {
  const owner = await requireOwner("/admin/config");
  const { saveScopes } = await import("@/lib/setting-scope-save");
  const r = await saveScopes(owner.userId, f).catch((e) => (console.error("scopes save failed", e), { ok: false as const, error: "something went wrong. Nothing changed." }));
  revalidatePath("/admin", "layout");
  redirect(r.ok ? "/admin/config?ok=published#setting-scopes" : `/admin/config?${msgQuery(`Not saved: ${r.error}`, "err")}#setting-scopes`);
}
