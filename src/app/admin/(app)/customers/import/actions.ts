"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";

/** A484: add customers from pasted rows (Owner and Secretary). Refused while customerImportOn is Off. */
export async function importCustomersAction(form: FormData) {
  const s = await requireStaff(["owner", "secretary"]);
  const L = await import("@/lib/customer-import");
  if (!L.customerImportOn((await getSettings()) as unknown as Record<string, unknown>)) redirect("/admin/customers");
  let text: string;
  try {
    const r = await L.importCustomers(String(form.get("rows") ?? "").slice(0, 80000), s.userId);
    text = `Added ${r.added.length} customer${r.added.length === 1 ? "" : "s"}.` + (r.skipped.length ? ` Skipped ${r.skipped.length}: ${r.skipped.slice(0, 10).map((k) => `line ${k.line} (${k.reason})`).join(", ")}.` : "");
  } catch (e) {
    if (!(e instanceof L.CustomerImportError)) throw e;
    text = e.message;
  }
  revalidatePath("/admin/customers");
  redirect(`/admin/customers/import?${msgQuery(text, "ci")}`);
}
