"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting, type Settings } from "@/lib/settings";
import { RING_KEYS, RING_ROUNDS_MAX, RING_TARGETS_MAX, extensionName, extensionNumber, parseExtraLines, parseTargets, type RingKey } from "@/lib/ivr/routing";

/** Setting names for each key's ring list (key 0 is the operator list). */
function names(k: RingKey) {
  return k === "0"
    ? ({ targets: "operatorTargets", mode: "operatorMode", accept: "operatorAcceptPrompt" } as const)
    : ({ targets: `ringTargets${k}`, mode: `ringMode${k}`, accept: `ringAccept${k}` } as const);
}

/** Owner only: who rings for a main-menu key (2, 4, 5, 6, 8 or 0). Validated and audited. */
export async function saveRoutingAction(_prev: { ok?: boolean; message?: string } | null, form: FormData): Promise<{ ok?: boolean; message?: string }> {
  const owner = await requireOwner("/admin/settings");
  const k = String(form.get("ringKey") || "0") as RingKey;
  if (!(RING_KEYS as readonly string[]).includes(k)) return { ok: false, message: "Unknown menu key." };
  const n = names(k);
  const { targets, errors } = parseTargets(String(form.get("targets") || "").trim());
  if (errors.length) return { ok: false, message: errors[0] };
  // New plan 9C item 21 (Abraham, Dec 2, 2026): up to 20 numbers (was 10) and 10 rounds (was 5)
  if (targets.length > RING_TARGETS_MAX) return { ok: false, message: `Up to ${RING_TARGETS_MAX} numbers.` };
  const number = String(form.get("number") ?? "").trim();
  if (!/^\d{0,4}$/.test(number)) return { ok: false, message: "The extension number must be up to 4 digits, or blank for no number." };
  const all = await getSettings();
  const clash = RING_KEYS.find((o) => o !== k && number && extensionNumber(all as never, o) === number);
  if (clash) return { ok: false, message: `Extension ${number} is already ${extensionName(all as never, clash)}. Choose another number.` };
  // Phone Line audit (Dec 3, 2026): the added extensions are checked too (that save already checks these lines), so a
  // line and an added extension never share a number and neither is left unreachable
  const extra = number ? parseExtraLines((all as Record<string, unknown>).ringExtraLines).lines.find((l) => l.number === number) : undefined;
  if (extra) return { ok: false, message: `Extension ${number} is already the added extension ${extra.name}. Choose another number.` };
  const lineOn = form.get("lineOn") === "on";
  const fallback = form.get("fallback") === "voicemail" ? "voicemail" : "operator";
  const showHotline = form.get("showHotline") === "on";
  const roundsIn = Number(String(form.get("attempts") ?? "").trim() || "3");
  if (!(Number.isInteger(roundsIn) && roundsIn >= 1 && roundsIn <= RING_ROUNDS_MAX)) return { ok: false, message: `Times to ring the list: 1 to ${RING_ROUNDS_MAX}.` };
  const modeIn = String(form.get("mode") ?? "");
  const mode = modeIn === "simultaneous" || modeIn === "staggered" ? modeIn : "sequential"; // A6: "staggered" rings later phones later
  const accept = form.get("accept") === "on";
  const name = String(form.get("name") ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  const announce = String(form.get("announce") ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (announce && !/press 1/i.test(announce)) return { ok: false, message: 'The announcement must tell staff to "press 1" to accept.' };
  const attempts = String(roundsIn);
  const afterHours = form.get("afterHours") === "on";
  const time = (v: FormDataEntryValue | null) => {
    const t = String(v ?? "").trim();
    const m = /^(\d{1,2}):(\d{2})$/.exec(t);
    return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? t : "";
  };
  const afterFrom = time(form.get("afterFrom"));
  const afterTo = time(form.get("afterTo"));
  // Extra check I4 (Nov 27, 2026), updated by the Phone Line audit (Dec 3, 2026): since Hotline A item 24 a window that
  // crosses midnight (8:00 PM until 2:00 AM) rings, so it is saved; only the same time for both (never rings) is refused
  const minutes = (t: string) => Number(t.split(":")[0]) * 60 + Number(t.split(":")[1]);
  if (afterFrom && afterTo && minutes(afterTo) === minutes(afterFrom))
    return { ok: false, message: "Not saved: the after-hours From and Until times are the same, so the line would never ring. A window may go past midnight, for example 8:00 PM until 2:00 AM." };
  const erevTo = time(form.get("erevTo"));
  const erevToSummer = time(form.get("erevToSummer"));
  const erevBefore = String(Math.min(240, Math.max(0, Math.round(Number(form.get("erevBefore")) || 0))));
  const before = await getSettings();
  const normalized = targets.map((t) => `${t.label} | ${t.phone} | ${t.ringSeconds}`).join("\n");
  await saveSetting(n.targets as keyof Settings, normalized as never, owner.userId);
  await saveSetting(n.mode as keyof Settings, mode as never, owner.userId);
  await saveSetting(n.accept as keyof Settings, accept as never, owner.userId);
  await saveSetting(`ringName${k}` as keyof Settings, name as never, owner.userId);
  await saveSetting(`ringAnnounce${k}` as keyof Settings, announce as never, owner.userId);
  await saveSetting(`ringAttempts${k}` as keyof Settings, attempts as never, owner.userId);
  await saveSetting(`ringAfterHours${k}` as keyof Settings, afterHours as never, owner.userId);
  await saveSetting(`ringAfterFrom${k}` as keyof Settings, afterFrom as never, owner.userId);
  await saveSetting(`ringAfterTo${k}` as keyof Settings, afterTo as never, owner.userId);
  await saveSetting(`ringErevTo${k}` as keyof Settings, erevTo as never, owner.userId);
  await saveSetting(`ringErevToSummer${k}` as keyof Settings, erevToSummer as never, owner.userId);
  await saveSetting(`ringErevBefore${k}` as keyof Settings, erevBefore as never, owner.userId);
  await saveSetting(`ringNumber${k}` as keyof Settings, number as never, owner.userId);
  await saveSetting(`ringOn${k}` as keyof Settings, lineOn as never, owner.userId);
  if (k !== "0") await saveSetting(`ringFallback${k}` as keyof Settings, fallback as never, owner.userId);
  await saveSetting(`ringShowHotline${k}` as keyof Settings, showHotline as never, owner.userId);
  await db.insert(schema.auditLog).values({
    userId: owner.userId,
    action: "settings.routing_updated",
    entityType: "settings",
    entityId: `ring_key_${k}`,
    before: { targets: before[n.targets], mode: before[n.mode], accept: before[n.accept], name: before[`ringName${k}` as keyof Settings], number: before[`ringNumber${k}` as keyof Settings], lineOn: before[`ringOn${k}` as keyof Settings], fallback: k === "0" ? undefined : before[`ringFallback${k}` as keyof Settings], showHotline: before[`ringShowHotline${k}` as keyof Settings] },
    after: { targets: normalized, mode, accept, name, announce, attempts, afterHours, afterFrom, afterTo, erevTo, erevToSummer, erevBefore, number, lineOn, fallback: k === "0" ? undefined : fallback, showHotline },
  });
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Saved." };
}

/** Owner only: the name of key 9 (feedback and comments voicemail), shown in voicemail alerts. Audited. */
export async function saveFeedbackNameAction(_prev: { ok?: boolean; message?: string } | null, form: FormData): Promise<{ ok?: boolean; message?: string }> {
  const owner = await requireOwner("/admin/settings");
  const name = String(form.get("name") ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  const announce = String(form.get("announce") ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (announce && !/press 1/i.test(announce)) return { ok: false, message: 'The announcement must tell staff to "press 1" to accept.' };
  const attempts = String(Math.min(5, Math.max(1, Number(form.get("attempts")) || 3)));
  const afterHours = form.get("afterHours") === "on";
  const before = (await getSettings()).ringName9;
  await saveSetting("ringName9", name, owner.userId);
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.extension_name_updated", entityType: "settings", entityId: "ring_key_9", before: { name: before }, after: { name } });
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Saved." };
}

/**
 * New plan 9C item 21, rule R6: undo the last save of one line (every setting that save changed goes back). Owner only;
 * the undo is itself a change in the history.
 */
export async function undoRoutingAction(form: FormData): Promise<void> {
  const owner = await requireOwner("/admin/settings");
  const k = String(form.get("ringKey") || "0") as RingKey;
  if (!(RING_KEYS as readonly string[]).includes(k)) return;
  const n = names(k);
  const keys = [n.targets, n.mode, n.accept, ...["ringName", "ringAnnounce", "ringAttempts", "ringAfterHours", "ringAfterFrom", "ringAfterTo", "ringErevTo", "ringErevToSummer", "ringErevBefore", "ringNumber", "ringOn", "ringShowHotline", ...(k === "0" ? [] : ["ringFallback"])].map((x) => `${x}${k}`)] as (keyof Settings)[];
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  await undoLastSettingsChange(keys, owner.userId, `Phone settings: line ${k}`);
  revalidatePath("/admin", "layout");
}

/** Item 21: extensions the Owner adds (number | name). Shown as "Needs Claude to Connect" until code rings them. */
export async function saveExtraLinesAction(form: FormData): Promise<void> {
  const owner = await requireOwner("/admin/settings");
  const { redirect } = await import("next/navigation");
  const { msgQuery } = await import("@/lib/url-message");
  const back = (m: string): never => redirect(`/admin/phone/settings?${msgQuery(m)}#extra-lines`);
  const text = String(form.get("lines") ?? "").trim();
  const { lines, problem } = parseExtraLines(text);
  if (problem) back(problem);
  const all = await getSettings();
  const taken = lines.find((l) => RING_KEYS.some((k) => extensionNumber(all as never, k) === l.number));
  if (taken) back(`Extension ${taken.number} is already used by a line above. Choose another number.`);
  await saveSetting("ringExtraLines", lines.map((l) => `${l.number} | ${l.name}`).join("\n"), owner.userId);
  revalidatePath("/admin", "layout");
  // Phone Line audit (Dec 3, 2026): reached by a submenu, callers pick with keys 1 to 9, so only the first 9 are offered
  const hidden = all.extReachedBy === "submenu" && lines.length > 9 ? ` Callers reach them by a submenu with keys 1 to 9, so only the first 9 are offered; ${lines.slice(9).map((l) => `${l.number} ${l.name}`).join(", ")} cannot be picked there.` : "";
  back(`Saved. New extensions need Claude to connect them before they ring.${hidden}`);
}
