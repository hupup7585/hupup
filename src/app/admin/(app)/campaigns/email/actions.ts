"use server";

import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { sendBlast } from "@/lib/email-blast";

/** A527: send a new email newsletter, or the rest of one (Owner only; switch emailBlastOn). */
export async function emailBlastAction(form: FormData) {
  const s = await requireOwner("/admin/campaigns/email");
  if (s.role !== "owner") redirect("/admin/campaigns/email?err=off");
  const id = String(form.get("id") ?? "").trim();
  const r = await sendBlast(id ? { id } : { subject: String(form.get("subject") ?? ""), body: String(form.get("body") ?? "") }, { userId: s.userId });
  redirect(r.ok ? `/admin/campaigns/email?id=${r.id}&sent=${r.sent}&left=${r.left}` : `/admin/campaigns/email?err=${r.error}`);
}
