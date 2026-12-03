"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { msgQuery } from "@/lib/url-message";

/**
 * My Settings (deep check addendum (6), Abraham, Dec 2, 2026, 10:45 PM ET): a staff member changes a setting the Owner
 * handed to their role. Saved as a draft for the Owner to publish; published at once only with the Approve Settings tick.
 */
export async function saveMySettingAction(f: FormData) {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  const key = String(f.get("key") ?? "");
  const raw = f.get("valueType") === "bool" ? (f.get("value") === "on" ? "on" : "off") : String(f.get("value") ?? "");
  let m = "";
  let err = false;
  try {
    const { getSettings } = await import("@/lib/settings");
    const { mayChange } = await import("@/lib/setting-change-roles");
    if (!(await mayChange(staff, key, (await getSettings()) as unknown as Record<string, unknown>))) throw new Error("Only the Owner, or someone the Owner allowed for this setting, can change it.");
    const { saveDraft, publishDraft } = await import("@/lib/config-versions");
    const d = await saveDraft(key, raw, staff.userId ?? null, `${String(f.get("reason") ?? "").trim() || "Changed on My Settings"} (by ${staff.name || "staff"})`);
    const { can } = await import("@/lib/staff-perms");
    if (staff.role === "owner" || (await can(staff, "action:approveSettings"))) {
      await publishDraft(key, d.id, staff.userId ?? null);
      m = "Saved and live.";
    } else m = "Saved as a draft. It goes live when the Owner publishes it.";
    revalidatePath("/admin", "layout");
  } catch (e) {
    err = true;
    m = `Not saved: ${e instanceof Error ? e.message : "something went wrong."}`;
  }
  redirect(`/admin/my-settings?${msgQuery(m, err ? "err" : "m")}`);
}
