"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";

/** New plan NP-W32 (Dec 3, 2026): staff change a website inquiry (status, assignment, a note, a customer link). */
export async function changeInquiryAction(f: FormData) {
  const s = await requireStaff(["owner", "secretary"]);
  const id = Number(f.get("id"));
  if (!isDbId(id)) redirect(`/admin/inquiries?${msgQuery("That inquiry was not found.", "err")}`);
  const num = (k: string) => {
    const v = String(f.get(k) ?? "");
    if (v === "") return undefined;
    if (v === "none") return null;
    const n = Number(v);
    return isDbId(n) ? n : undefined;
  };
  const { changeInquiry } = await import("@/lib/inquiries");
  const r = await changeInquiry(id, s.name || s.role, {
    status: f.get("status") ? String(f.get("status")) : undefined,
    assignedTo: num("assignedTo"),
    customerId: f.get("customerConfirm") === "on" ? num("customerId") : undefined,
    note: String(f.get("note") ?? ""),
  });
  revalidatePath("/admin/inquiries");
  redirect(`/admin/inquiries?${msgQuery(r.message, r.ok ? "ok" : "err")}#inquiry-${id}`);
}

/** Coverage A495/A496 (switch inquiryTasksOn, Off): a follow-up task or an appointment on one inquiry. */
export async function addInquiryTaskAction(f: FormData) {
  const s = await requireStaff(["owner", "secretary"]);
  const id = Number(f.get("id"));
  if (!isDbId(id)) redirect(`/admin/inquiries?${msgQuery("That inquiry was not found.", "err")}`);
  const { getSettings } = await import("@/lib/settings");
  const t = await import("@/lib/inquiry-tasks");
  if (!t.inquiryTasksOn((await getSettings()) as unknown as Record<string, unknown>)) redirect(`/admin/inquiries?${msgQuery("Tasks on inquiries are off in Settings.", "err")}`);
  const r = await t.addInquiryTask(id, { kind: String(f.get("kind") ?? ""), title: String(f.get("title") ?? ""), date: String(f.get("date") ?? ""), time: String(f.get("time") ?? "") }, { userId: s.userId, name: s.name || s.role });
  revalidatePath("/admin/inquiries");
  redirect(`/admin/inquiries?${msgQuery(r.message, r.ok ? "ok" : "err")}#inquiry-${id}`);
}
