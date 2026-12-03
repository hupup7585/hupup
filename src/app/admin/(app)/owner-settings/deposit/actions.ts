"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";

const KEYS = ["depositOn", "depositKind", "depositValue", "depositBalanceDaysBefore"] as const;
export type DepositResult = { ok: boolean; message: string };

/** Item 46 (new plan, Abraham, Dec 2, 2026): the deposit settings. Owner only, checked, logged; undo below. */
export async function saveDepositAction(v: { on: boolean; kind: string; value: string; days: string }): Promise<DepositResult> {
  const me = await requireOwner("/admin/owner-settings/deposit");
  const before0 = (await getSettings()) as unknown as Record<string, unknown>;
  // Payments A57 (Dec 3, 2026): "Each Item's Own Deposit" only while depositPerItemOn is on (Off = today's two choices)
  const perItemOn = before0.depositPerItemOn === true || before0.depositPerItemOn === "true";
  if (v.kind === "perItem" && !perItemOn) return { ok: false, message: "Each item's own deposit is switched off (Deposit per Item, in All Settings)." };
  const kind = v.kind === "amount" ? "amount" : v.kind === "perItem" ? "perItem" : "percent";
  const t = String(v.value ?? "").trim();
  let value: string;
  if (kind === "perItem") {
    value = String(before0.depositValue ?? ""); // not used for a per-item deposit; kept as it was
  } else if (kind === "percent") {
    if (!/^\d{1,3}$/.test(t) || Number(t) < 1 || Number(t) > 100) return { ok: false, message: "The deposit percent is a whole number from 1 to 100." };
    value = String(Number(t));
  } else {
    if (!/^\d{1,6}(\.\d{1,2})?$/.test(t) || Number(t) <= 0 || Number(t) > 100_000) return { ok: false, message: "The deposit amount is dollars and cents up to $100,000, like 50 or 49.99." };
    value = String(Math.round(Number(t) * 100));
  }
  const days = String(v.days ?? "").trim() || "0"; // blank = on the delivery day, as to start
  if (!/^\d{1,2}$/.test(days) || Number(days) > 60) return { ok: false, message: "Days before delivery: a whole number from 0 to 60." };
  const next: Record<(typeof KEYS)[number], string> = { depositOn: v.on ? "yes" : "no", depositKind: kind, depositValue: value, depositBalanceDaysBefore: String(Number(days)) };
  const before = (await getSettings()) as unknown as Record<string, unknown>;
  // Books request B-20 (Dec 3, 2026): no deposit for customers without approved words (pay-link-reopen-guard's pattern)
  const refusal = (await import("@/lib/deposit-rules")).depositOnRefusal(next.depositOn, before.depositWords);
  if (refusal) return { ok: false, message: refusal };
  const changed: Record<string, [string, string]> = {};
  for (const k of KEYS) {
    if (String(before[k] ?? "") === next[k]) continue;
    await saveSetting(k as never, next[k] as never, me.userId ?? null, "Settings: Deposit");
    changed[k] = [String(before[k] ?? ""), next[k]];
  }
  if (Object.keys(changed).length) await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "settings.deposit_saved", entityType: "settings", entityId: "deposit", after: changed });
  revalidatePath("/admin/owner-settings/deposit");
  return { ok: true, message: Object.keys(changed).length ? "Saved the deposit settings." : "No changes." };
}

export async function undoDepositAction(): Promise<DepositResult> {
  const me = await requireOwner("/admin/owner-settings/deposit");
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const r = await undoLastSettingsChange(KEYS as never, me.userId ?? null, "Settings: Deposit");
  revalidatePath("/admin/owner-settings/deposit");
  if (!r.restored.length) return { ok: false, message: "Nothing has been changed here yet." };
  return { ok: true, message: "The last change was undone." };
}
