"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { BUSINESS_NUMBER_DEFAULTS, parseSharedNumbers, twilioHasNumber, usNumber } from "@/lib/business-numbers";

// Audit Dec 2, 2026: infoAlertPhone moved to Owner Alerts (item 37) and has no field here, so this page no longer
// checks or saves it (an old bad value used to block every save with no field to fix it).
const KEYS = ["businessHotline", "callbackCallerId", "sharedNumbers"] as const;
export type NumbersResult = { ok: boolean; message: string };

/** Item 65 (new plan, Abraham, Dec 2, 2026): the business numbers. Owner only, checked, logged; undo below. */
export async function saveBusinessNumbersAction(v: { hotline: string; infoAlertPhone?: string; callbackCallerId: string; shared: { label: string; number: string }[] }): Promise<NumbersResult> {
  const me = await requireOwner("/admin/owner-settings/business-numbers");
  const one = (label: string, raw: string): string | NumbersResult => {
    const t = String(raw ?? "").trim();
    if (!t) return "";
    return usNumber(t) ?? { ok: false, message: `${label}: a 10-digit US number like (845) 777-7585, or blank.` };
  };
  const hotline = one("Hotline", v.hotline);
  const callback = one("Call-back number", v.callbackCallerId);
  for (const x of [hotline, callback]) if (typeof x !== "string") return x;
  // deep check A-24: the phone now shows the call-back number, so it must be one of the Twilio account's own numbers
  const was = String(((await getSettings()) as unknown as Record<string, unknown>).callbackCallerId ?? "");
  if (callback && callback !== was && callback !== BUSINESS_NUMBER_DEFAULTS.callbackCallerId) {
    const has = await twilioHasNumber(callback as string);
    if (has === "no") return { ok: false, message: "Call-back number: that number is not on the Twilio account, so a call cannot show it. Use one of the account's numbers, or blank." };
    if (has === "unknown") return { ok: false, message: "Call-back number: Twilio's number list could not be checked just now, so it was not saved. Please try again." };
  }
  const rows = (v.shared ?? []).filter((r) => String(r?.label ?? "").trim() || String(r?.number ?? "").trim());
  const shared = parseSharedNumbers(rows);
  if (shared.length !== rows.length) return { ok: false, message: "Each shared number needs a name and a 10-digit US number." };
  const next: Record<(typeof KEYS)[number], string> = { businessHotline: hotline as string, callbackCallerId: callback as string, sharedNumbers: JSON.stringify(shared) };
  const before = (await getSettings()) as unknown as Record<string, unknown>;
  const changed: Record<string, [string, string]> = {};
  for (const k of KEYS) {
    if (String(before[k] ?? "") === next[k]) continue;
    await saveSetting(k as never, next[k] as never, me.userId ?? null, "Settings: Business numbers");
    changed[k] = [String(before[k] ?? ""), next[k]];
  }
  if (Object.keys(changed).length) await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "settings.business_numbers_saved", entityType: "settings", entityId: "businessNumbers", after: changed });
  revalidatePath("/admin/owner-settings/business-numbers");
  return { ok: true, message: Object.keys(changed).length ? "Saved the business numbers." : "No changes." };
}

export async function undoBusinessNumbersAction(): Promise<NumbersResult> {
  const me = await requireOwner("/admin/owner-settings/business-numbers");
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const r = await undoLastSettingsChange(KEYS as never, me.userId ?? null, "Settings: Business numbers");
  revalidatePath("/admin/owner-settings/business-numbers");
  if (!r.restored.length) return { ok: false, message: "Nothing has been changed here yet." };
  return { ok: true, message: "The last change was undone." };
}
