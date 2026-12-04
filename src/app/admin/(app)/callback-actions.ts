"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { markCalledBack } from "@/lib/callback-list";

/** P-B: staff called the caller back; the request leaves the Call Backs list (kept on the call). */
export async function markCalledBackAction(form: FormData) {
  const who = await requireStaff(["owner", "secretary"]);
  const sid = String(form.get("callSid") ?? "");
  if (sid) await markCalledBack(sid, who.userId ?? null);
  revalidatePath("/admin");
}
