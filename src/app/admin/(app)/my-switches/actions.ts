"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { msgQuery } from "@/lib/url-message";

/** A switch the Owner opened to this role (All Settings > Where, When and Who); the Owner may change any. */
export async function saveMySwitchAction(f: FormData) {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  const { saveScopedSwitch } = await import("@/lib/setting-scope-save");
  const r = await saveScopedSwitch({ userId: staff.userId, role: staff.role }, String(f.get("key") ?? ""), String(f.get("value") ?? ""));
  revalidatePath("/admin", "layout");
  redirect(r.ok ? "/admin/my-switches?ok=1" : `/admin/my-switches?${msgQuery(`Not saved: ${r.error}`, "err")}`);
}
