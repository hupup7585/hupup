"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";

/** New plan A323 (Dec 3, 2026): an attention flag on a website inquiry. Owner and Secretary; refused while leadFlagsOn is Off. */
export async function setInquiryFlagAction(f: FormData) {
  const s = await requireStaff(["owner", "secretary"]);
  const id = Number(f.get("id"));
  if (!isDbId(id)) redirect(`/admin/inquiries?${msgQuery("That inquiry was not found.", "err")}`);
  const L = await import("@/lib/order-more");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (!L.leadFlagsOn(st)) redirect(`/admin/inquiries?${msgQuery("Attention flags are turned off in Settings.", "err")}`);
  let ok = true;
  let m = "Flag saved.";
  try {
    // record: setFlag writes staff_entries "ord_flag" and the auditLog row "inquiry.flag"
    if (!(await L.setFlag("inquiry", id, String(f.get("flag") ?? ""), st, { userId: s.userId ?? null, role: s.role }))) m = "No change.";
  } catch (e) {
    if (!(e instanceof L.OrderMoreError)) throw e;
    ok = false;
    m = `Not saved: ${e.message}`;
  }
  revalidatePath("/admin/inquiries");
  redirect(`/admin/inquiries?${msgQuery(m, ok ? "ok" : "err")}#inquiry-${id}`);
}
