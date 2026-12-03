"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { msgQuery } from "@/lib/url-message";

/**
 * Setting options screen (deep check addenda 1-3, Abraham, Dec 2, 2026, 10:45-10:50 PM ET), Owner only: the value, the
 * option rules (where and when another value applies) and who may change it. Every change is kept in the history.
 */
const back = (key: string, m: string, kind: "ok" | "err" = "ok") => redirect(`/admin/config/options?key=${encodeURIComponent(key)}&${msgQuery(m, kind === "err" ? "err" : undefined)}`);
const all = (f: FormData, n: string) => f.getAll(n).map(String);

async function saveRules(json: string, userId: number | null, why: string) {
  const { checkRuleList } = await import("@/lib/setting-options-check");
  const bad = checkRuleList(json);
  if (bad) throw new Error(bad);
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("optionRules", json, userId, why);
  revalidatePath("/", "layout");
  revalidatePath("/admin", "layout");
}
async function currentRules() {
  const { rawSetting } = await import("@/lib/settings");
  const { parseOptionRules } = await import("@/lib/setting-options");
  return parseOptionRules(await rawSetting("optionRules"));
}

export async function addRuleAction(f: FormData) {
  const owner = await requireOwner("/admin/config/options");
  const key = String(f.get("key") ?? "");
  const { buildRule } = await import("@/lib/setting-options-check");
  const r = buildRule({
    key,
    value: f.get("valueType") === "bool" ? (f.get("value") === "on" ? "on" : "off") : String(f.get("value") ?? ""),
    on: f.get("ruleOn") === "on",
    channels: all(f, "channels"),
    categoryIds: all(f, "categoryIds"),
    productIds: all(f, "productIds"),
    customers: String(f.get("customers") ?? ""),
    orders: String(f.get("orders") ?? ""),
    from: String(f.get("from") ?? ""),
    to: String(f.get("to") ?? ""),
    weekdays: all(f, "weekdays"),
    shabbos: String(f.get("shabbos") ?? "any"),
    note: String(f.get("note") ?? ""),
  });
  if (!r.ok) back(key, `Not saved: ${r.error}`, "err");
  let m = "Rule saved.";
  try {
    const list = await currentRules();
    await saveRules(JSON.stringify([...list, (r as { rule: unknown }).rule]), owner.userId ?? null, `Option rule added for ${key}`);
    if (!(r as { rule: { on: boolean } }).rule.on) m = "Rule saved, switched Off. Switch it on when you want it used.";
  } catch (e) {
    back(key, `Not saved: ${e instanceof Error ? e.message : "something went wrong."}`, "err");
  }
  back(key, m);
}

async function changeRule(f: FormData, fn: (list: Awaited<ReturnType<typeof currentRules>>, i: number) => void, done: string) {
  const owner = await requireOwner("/admin/config/options");
  const key = String(f.get("key") ?? "");
  const id = String(f.get("id") ?? "");
  try {
    const list = await currentRules();
    const i = list.findIndex((x) => x.id === id && x.key === key);
    if (i < 0) throw new Error("That rule is no longer on the list.");
    fn(list, i);
    await saveRules(JSON.stringify(list), owner.userId ?? null, `${done} (${key})`);
  } catch (e) {
    back(key, `Not saved: ${e instanceof Error ? e.message : "something went wrong."}`, "err");
  }
  back(key, done);
}
export async function toggleRuleAction(f: FormData) {
  await changeRule(f, (l, i) => void (l[i].on = !l[i].on), "Rule switched");
}
export async function deleteRuleAction(f: FormData) {
  await changeRule(f, (l, i) => void l.splice(i, 1), "Rule removed");
}
export async function moveRuleAction(f: FormData) {
  const dir = f.get("dir") === "up" ? -1 : 1;
  await changeRule(f, (l, i) => {
    // moves past the next rule of the same setting (the lower one wins)
    let j = i + dir;
    while (j >= 0 && j < l.length && l[j].key !== l[i].key) j += dir;
    if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
  }, "Rule moved");
}

/** Who may change this setting besides the Owner (default: nobody). */
export async function saveWhoAction(f: FormData) {
  const owner = await requireOwner("/admin/config/options");
  const key = String(f.get("key") ?? "");
  try {
    const { rawSetting, saveSetting } = await import("@/lib/settings");
    const { parseChangeRoles, delegable } = await import("@/lib/setting-change-roles");
    const { configDef } = await import("@/lib/config-registry");
    if (!delegable(configDef(key))) throw new Error("This setting stays the Owner's alone.");
    const map = parseChangeRoles(await rawSetting("settingChangeRoles"));
    const who = all(f, "who").filter((w) => /^(secretary|delivery|role:\d{1,9})$/.test(w));
    if (who.length) map[key] = [...new Set(who)];
    else delete map[key];
    const { checkChangeRoles } = await import("@/lib/setting-options-check");
    const bad = checkChangeRoles(JSON.stringify(map));
    if (bad) throw new Error(bad);
    await saveSetting("settingChangeRoles", JSON.stringify(map), owner.userId ?? null, `Who may change ${key}`);
  } catch (e) {
    back(key, `Not saved: ${e instanceof Error ? e.message : "something went wrong."}`, "err");
  }
  back(key, "Saved who may change it.");
}

/** Set the value right here: saved and published at once (the Owner); customer words stay a draft on All Settings. */
export async function saveValueAction(f: FormData) {
  const owner = await requireOwner("/admin/config/options");
  const key = String(f.get("key") ?? "");
  const raw = f.get("valueType") === "bool" ? (f.get("value") === "on" ? "on" : "off") : String(f.get("value") ?? "");
  try {
    const { saveDraft, publishDraft } = await import("@/lib/config-versions");
    const { configDef } = await import("@/lib/config-registry");
    const def = configDef(key);
    if (!def || def.mode !== "edit") throw new Error("This setting is changed on its own page.");
    if (def.wording) throw new Error("These are customer words: save them on All Settings and tick that you approve the exact words.");
    const d = await saveDraft(key, raw, owner.userId ?? null, String(f.get("reason") ?? "").trim() || "Set on its options screen");
    await publishDraft(key, d.id, owner.userId ?? null);
  } catch (e) {
    back(key, `Not saved: ${e instanceof Error ? e.message : "something went wrong."}`, "err");
  }
  revalidatePath("/", "layout");
  revalidatePath("/admin", "layout");
  back(key, "Saved and live.");
}
