"use server";

import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { sendBulkOrderText } from "@/lib/bulk-order-texts";

/** A38 / CR-B90: send one order text to a group of orders (Owner only; switch bulkOrderTextsOn). */
export async function bulkOrderTextAction(form: FormData) {
  const s = await requireOwner("/admin/messages/bulk");
  if (s.role !== "owner" || ((await getSettings()) as unknown as Record<string, unknown>).bulkOrderTextsOn !== true) redirect("/admin/messages/bulk?err=off");
  const stop = form.get("stop") === "pickup" ? "pickup" : form.get("stop") === "both" ? "both" : "delivery";
  const r = await sendBulkOrderText({ from: String(form.get("from") ?? ""), to: String(form.get("to") ?? ""), stop, body: String(form.get("body") ?? ""), reason: String(form.get("reason") ?? ""), kind: String(form.get("kind") ?? "") }, { userId: s.userId });
  redirect(r.ok ? `/admin/messages/bulk?sent=${r.sent}&notSent=${r.notSent}&already=${r.already}` : `/admin/messages/bulk?err=${r.error}`);
}
