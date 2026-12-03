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

/** New plan A477 (recordFilesOn, Off): a file kept on the customer; "show on every order" puts it on their orders too. */
export async function addCustomerFileAction(form: FormData) {
  const me = await requireStaff(["owner", "secretary"]);
  const id = Number(form.get("customerId"));
  if (!isDbId(id)) redirect("/admin/customers");
  const lib = await import("@/lib/order-extras");
  const back = (m: string) => redirect(`/admin/customers/${id}?${msgQuery(m)}#customer-files`);
  if (!lib.recordFilesOn((await getSettings()) as unknown as Record<string, unknown>)) back("Files are turned off in Settings.");
  const f = form.get("file");
  if (!(f instanceof File)) back("Choose a file first.");
  const file = f as File;
  let message = "File added.";
  try {
    // record: addRecordFile writes the auditLog row "customer.file_added"
    await lib.addRecordFile({ type: "customer", id }, { name: file.name, type: file.type, data: new Uint8Array(await file.arrayBuffer()) }, { userId: me.userId ?? null }, { reuse: form.get("reuse") === "1" });
  } catch (e) {
    if (!(e instanceof lib.ExtrasError)) throw e;
    message = `Not saved: ${e.message}`;
  }
  revalidatePath(`/admin/customers/${id}`);
  back(message);
}
