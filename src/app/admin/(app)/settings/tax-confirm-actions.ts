"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings, saveSetting } from "@/lib/settings";
import { todayISO } from "@/lib/dates";

/** New plan WF-6-10: the Owner confirms the sales tax rate in use (who, when, checked with whom). */
export async function confirmTaxRateAction(form: FormData) {
  const me = await requireOwner("/admin/settings");
  const st = await getSettings();
  const checkedWith = String(form.get("checkedWith") ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  const value = JSON.stringify({ percent: String(st.salesTaxPercent), by: me.name, day: todayISO(), checkedWith });
  await saveSetting("taxConfirmed", value, me.userId ?? null, `Sales tax ${st.salesTaxPercent}% confirmed${checkedWith ? ` (checked with ${checkedWith})` : ""}`);
  revalidatePath("/admin/settings");
  redirect("/admin/settings#tax");
}
