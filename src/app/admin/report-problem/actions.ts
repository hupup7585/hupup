"use server";

import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";

/** New-plan item A846: send a staff problem report (only while bugReportOn is on). */
export async function reportProblemAction(form: FormData) {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  const { getSettings } = await import("@/lib/settings");
  if (((await getSettings()) as unknown as Record<string, unknown>).bugReportOn !== true) redirect("/admin/report-problem");
  const r = await (await import("@/lib/bug-reports")).fileBugReport({ userId: staff.userId, name: staff.name, role: staff.role }, { what: String(form.get("what") || ""), where: String(form.get("where") || "") });
  redirect(r.ok ? "/admin/report-problem?ok=1" : `/admin/report-problem?err=${r.error}`);
}
