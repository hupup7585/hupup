"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner, requireStaff } from "@/lib/auth";
import { msgQuery } from "@/lib/url-message";

/**
 * DEEP CHECK addendum: extra options per deep check setting (rules by channel, category, item, customer, order, dates,
 * weekdays and times, Shabbos/Yom Tov; who may change it). Saved into optionLayers through the usual draft and publish
 * steps (kept in the history, Undo works). A rule whose value is customer words stays a draft until the Owner ticks the
 * approval of the exact words.
 */
const ANCHOR = "\u0023";
const back = (key: string, ok: boolean, msg: string, page = "/admin/config"): never =>
  redirect(ok ? `${page}?ok=published&k=${encodeURIComponent(key)}${ANCHOR}${encodeURIComponent(key)}` : `${page}?${msgQuery(`Not saved: ${msg}`, "err")}&k=${encodeURIComponent(key)}${ANCHOR}${encodeURIComponent(key)}`);

const nums = (v: FormDataEntryValue | null) => {
  const t = String(v ?? "").trim();
  if (!t) return undefined;
  return t.split(/[\s,]+/).filter(Boolean).map(Number);
};

/** The rule typed in the form (conditions left empty match everything). */
async function ruleFromForm(f: FormData) {
  const L = await import("@/lib/option-layers");
  const when: import("@/lib/option-layers").LayerWhen = {};
  const channels = f.getAll("channels").map(String).filter((c) => (L.CHANNELS as readonly string[]).includes(c)) as import("@/lib/option-layers").Channel[];
  if (channels.length) when.channels = channels;
  for (const k of ["categories", "items", "customers", "orders"] as const) {
    const n = nums(f.get(k));
    if (n) when[k] = n;
  }
  for (const k of ["from", "to", "start", "end"] as const) {
    const t = String(f.get(k) ?? "").trim();
    if (t) when[k] = t;
  }
  const days = f.getAll("days").map(Number).filter((d) => Number.isInteger(d));
  if (days.length) when.days = days;
  const sh = String(f.get("shabbos") ?? "");
  if (sh === "only" || sh === "never") when.shabbos = sh;
  const raw = String(f.get("value") ?? "");
  const note = String(f.get("note") ?? "").trim().slice(0, 200);
  return { when, value: raw === "on" ? true : raw === "off" ? false : raw, ...(note ? { note } : {}) };
}

/** Saves new layers: draft, then published (unless words wait for approval). Returns null or the reason. */
async function saveLayers(next: import("@/lib/option-layers").Layers, userId: number | null, reason: string, approve: boolean): Promise<string | null> {
  const { ConfigError, publishDraft, saveDraft } = await import("@/lib/config-versions");
  const { db, schema } = await import("@/lib/db");
  const { and, eq, desc } = await import("drizzle-orm");
  try {
    await saveDraft("optionLayers", JSON.stringify(next), userId, reason);
    if (approve) {
      const [d] = await db.select().from(schema.configVersions).where(and(eq(schema.configVersions.key, "optionLayers"), eq(schema.configVersions.status, "draft"))).orderBy(desc(schema.configVersions.id)).limit(1);
      if (d) await publishDraft("optionLayers", d.id, userId, { approveWords: true });
    }
    return null;
  } catch (e) {
    if (e instanceof ConfigError) return e.message;
    console.error("options save failed", e);
    return "something went wrong. Nothing changed.";
  }
}

async function liveLayers() {
  const { rawSetting } = await import("@/lib/settings");
  return (await import("@/lib/option-layers")).parseLayers(await rawSetting("optionLayers"));
}

export async function addRuleAction(f: FormData) {
  const owner = await requireOwner("/admin/config");
  const key = String(f.get("key") ?? "");
  const L = await import("@/lib/option-layers");
  const { configDef } = await import("@/lib/config-registry");
  if (!L.layerAllowed(key, configDef(key))) back(key, false, "this setting has no extra options.");
  const words = Boolean(configDef(key)?.wording);
  const layers = await liveLayers();
  const rule = await ruleFromForm(f);
  const next = { ...layers, [key]: { ...(layers[key] ?? {}), rules: [...(layers[key]?.rules ?? []), rule] } };
  const err = await saveLayers(next, owner.userId, `Option rule added for ${key}`, !words || f.get("approveWords") === "on");
  revalidatePath("/", "layout");
  back(key, !err, err ?? "");
}

export async function removeRuleAction(f: FormData) {
  const owner = await requireOwner("/admin/config");
  const key = String(f.get("key") ?? "");
  const i = Number(f.get("index"));
  const layers = await liveLayers();
  const rules = [...(layers[key]?.rules ?? [])];
  if (!Number.isInteger(i) || i < 0 || i >= rules.length) back(key, false, "that rule is gone already.");
  rules.splice(i, 1);
  const next = { ...layers, [key]: { ...(layers[key] ?? {}), rules } };
  const err = await saveLayers(next, owner.userId, `Option rule ${i + 1} removed for ${key}`, true);
  revalidatePath("/", "layout");
  back(key, !err, err ?? "");
}

export async function setRolesAction(f: FormData) {
  const owner = await requireOwner("/admin/config");
  const key = String(f.get("key") ?? "");
  const roles = ["owner", ...f.getAll("roles").map(String).filter((r) => r === "secretary" || r === "delivery")];
  const layers = await liveLayers();
  const mode = String(f.get("who") ?? "today");
  const layer = { ...(layers[key] ?? {}) };
  if (mode === "today") delete layer.editRoles;
  else layer.editRoles = mode === "owner" ? ["owner"] : roles;
  const err = await saveLayers({ ...layers, [key]: layer }, owner.userId, `Who may change ${key}`, true);
  back(key, !err, err ?? "");
}

/** A chosen role changes a setting it was given (Settings I May Change). Customer words still wait for the Owner. */
export async function staffChangeAction(f: FormData) {
  const s = await requireStaff(["owner", "secretary", "delivery"]);
  const key = String(f.get("key") ?? "");
  const L = await import("@/lib/option-layers");
  const page = "/admin/account/settings";
  if (!L.mayChange(key, s.role, await liveLayers())) back(key, false, "you may not change this setting.", page);
  const { configDef } = await import("@/lib/config-registry");
  const def = configDef(key);
  const raw = def?.type === "bool" ? (f.get("value") === "on" ? "on" : "off") : String(f.get("value") ?? "");
  const { ConfigError, publishDraft, saveDraft } = await import("@/lib/config-versions");
  try {
    const v = await saveDraft(key, raw, s.userId ?? null, String(f.get("reason") ?? "") || `Changed by ${s.role}`);
    if (!def?.wording) await publishDraft(key, (v as { id: number }).id, s.userId ?? null, {});
  } catch (e) {
    back(key, false, e instanceof ConfigError ? e.message : "something went wrong. Nothing changed.", page);
  }
  revalidatePath("/", "layout");
  back(key, true, "", page);
}
