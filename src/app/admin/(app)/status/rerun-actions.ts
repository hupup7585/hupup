"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";

/** O18: run a failed job again (Owner only; the switch jobRerunButtons must be on). */
export async function rerunJobAction(form: FormData) {
  const me = await requireOwner("/admin/status");
  if (me.role !== "owner") return;
  const name = String(form.get("job") ?? "").slice(0, 200);
  if (!name) return;
  await (await import("@/lib/job-rerun")).rerunJob(name, me.userId);
  revalidatePath("/admin/status");
}
