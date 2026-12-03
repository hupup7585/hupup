"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";

/** New plan (Abraham's list, Dec 3, 2026): the customer page's Profile box (tags, own fields, referred by, ID note, checklist, block). */
export async function saveProfileAction(form: FormData) {
  const me = await requireStaff(["owner", "secretary"]);
  const id = Number(form.get("customerId"));
  if (!isDbId(id)) redirect("/admin/customers");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const lib = await import("@/lib/customer-profile");
  const back = (m: string) => redirect(`/admin/customers/${id}?${msgQuery(m)}#profile`);
  if (!lib.anyProfileOn(st)) back("The customer profile is turned off in Settings.");
  const f: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string" && k !== "checklist") f[k] = v;
  if (form.has("checklistShown")) f.checklist = form.getAll("checklist").map(String).join("\n");
  let message = "Profile saved.";
  try {
    // record: saveProfile writes the auditLog row "customer.profile" (before and after)
    if (!(await lib.saveProfile(id, f, st, { userId: me.userId ?? null, role: me.role }))) message = "No changes.";
  } catch (e) {
    if (!(e instanceof lib.ProfileError)) throw e;
    message = `Not saved: ${e.message}`;
  }
  revalidatePath(`/admin/customers/${id}`);
  back(message);
}
