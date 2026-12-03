"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { DEFAULT_WAYS, SIGN_IN_WAYS, type SignInWay } from "@/lib/sign-in-rules";

const KEYS = ["signInLockMinutes", "signInCodeMinutes", "signInCodeTries", "signInSessionHours", "signInCodeSends", "signInPassTries", "signInCodeTriesPerDay", "signInPasswordMin", "signInWays"] as const;
export type SignInResult = { ok: boolean; message: string };
export type SignInForm = { lockMinutes: string; codeMinutes: string; codeTries: string; sessionHours: string; codeSends?: string; passTries?: string; codeTriesDay?: string; passwordMin?: string; ways: Record<string, SignInWay[]> };

const LIMITS = {
  lockMinutes: ["signInLockMinutes", 5, 120, "Minutes a sign-in stays locked after too many wrong passwords"],
  codeMinutes: ["signInCodeMinutes", 5, 30, "Minutes a sign-in code works"],
  codeTries: ["signInCodeTries", 3, 10, "Wrong tries for one code"],
  sessionHours: ["signInSessionHours", 1, 24, "Hours a normal sign-in lasts"],
  codeSends: ["signInCodeSends", 3, 10, "Codes one person can ask for in 10 minutes"],
  passTries: ["signInPassTries", 3, 20, "Wrong passwords in a row before the lock"],
  codeTriesDay: ["signInCodeTriesPerDay", 5, 100, "Wrong codes in 24 hours before a 24-hour lock"],
  passwordMin: ["signInPasswordMin", 10, 64, "Shortest password"],
} as const;
/** Fields older forms may not send: today's value (R5). */
const TODAY: Record<keyof typeof LIMITS, string> = { lockMinutes: "15", codeMinutes: "10", codeTries: "5", sessionHours: "12", codeSends: "5", passTries: "5", codeTriesDay: "20", passwordMin: "10" };

/** Item 64 (new plan, Abraham, Dec 2, 2026): the sign-in numbers and ways for each role. Owner only, checked, logged. */
export async function saveSignInRulesAction(v: SignInForm): Promise<SignInResult> {
  const me = await requireOwner("/admin/staff");
  const next: Record<string, string> = {};
  for (const [field, [key, lo, hi, label]] of Object.entries(LIMITS)) {
    const t = String(v[field as keyof typeof LIMITS] ?? "").trim() || TODAY[field as keyof typeof LIMITS]; // blank = today's number
    if (!/^\d{1,3}$/.test(t) || Number(t) < lo || Number(t) > hi) return { ok: false, message: `${label}: a whole number from ${lo} to ${hi}.` };
    next[key] = String(Number(t));
  }
  const ways: Record<string, SignInWay[]> = {};
  for (const role of ["secretary", "delivery"]) {
    const list = [...new Set((v.ways?.[role] ?? []).filter((w) => w in SIGN_IN_WAYS))] as SignInWay[];
    if (!list.length) return { ok: false, message: "Each role needs at least one way to sign in." };
    // today's ways for a role are not stored, so saving the form unchanged changes nothing (R5)
    const same = list.length === DEFAULT_WAYS[role].length && list.every((w) => DEFAULT_WAYS[role].includes(w));
    if (!same) ways[role] = list;
  }
  next.signInWays = JSON.stringify(ways);
  const before = (await getSettings()) as unknown as Record<string, unknown>;
  const changed: Record<string, [string, string]> = {};
  for (const k of KEYS) {
    if (String(before[k] ?? "") === next[k]) continue;
    await saveSetting(k as never, next[k] as never, me.userId ?? null, "Staff: Sign-in rules");
    changed[k] = [String(before[k] ?? ""), next[k]];
  }
  if (Object.keys(changed).length) await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "settings.sign_in_rules_saved", entityType: "settings", entityId: "sign-in", after: changed });
  revalidatePath("/admin/staff");
  return { ok: true, message: Object.keys(changed).length ? "Saved the sign-in rules." : "No changes." };
}

export async function undoSignInRulesAction(): Promise<SignInResult> {
  const me = await requireOwner("/admin/staff");
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const r = await undoLastSettingsChange(KEYS as never, me.userId ?? null, "Staff: Sign-in rules");
  revalidatePath("/admin/staff");
  if (!r.restored.length) return { ok: false, message: "Nothing has been changed here yet." };
  return { ok: true, message: "The last change was undone." };
}
