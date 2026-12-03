"use server";

import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";

/** New plan EA-3 (reauthOn, Off): type your password or PIN again before a sensitive action. */
export async function confirmIdentityAction(fd: FormData) {
  const me = await requireStaff(["owner", "secretary", "delivery"]);
  const R = await import("@/lib/reauth");
  const next = R.safeNext(fd.get("next"));
  // record: confirmIdentity writes the auditLog row "auth.reauth_ok" or "auth.reauth_failed" for this session
  const r = await R.confirmIdentity({ userId: me.userId ?? null, sessionId: me.sessionId }, String(fd.get("secret") ?? ""));
  if (r === "ok") redirect(next);
  if (r === "signed_out") redirect("/admin/login");
  redirect(`${R.REAUTH_PATH}?next=${encodeURIComponent(next)}&e=${r === "no_password" ? "nopw" : "wrong"}`);
}
