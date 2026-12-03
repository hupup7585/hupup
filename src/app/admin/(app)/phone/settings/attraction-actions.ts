"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings, saveSetting } from "@/lib/settings";
import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { msgQuery } from "@/lib/url-message";
import { undoLastSettingsChange } from "@/lib/undo-settings";
import { PROMPTS } from "@/lib/ivr/prompts";
import { ATTRACTION_DEFAULT, ATTRACTION_MAX, ATTRACTION_TYPES, MAX_INSTR_PARTS, parseAttractionTypes, type AttractionLines } from "@/lib/attraction-lines";

/* New plan 9C item 23 (Abraham, Dec 2, 2026): key 2 and key 6 recordings per attraction type. Owner only; every slot is
   checked before anything is saved; in the settings history; Undo on the page. A line the same as today's is not kept. */
const back = (m: string): never => redirect(`/admin/phone/settings?${msgQuery(m, "am")}#attractions`);
const known = (v: string) => v in PROMPTS;

export async function saveAttractionLinesAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings");
  const out: AttractionLines = {};
  // 9C item 23: the added attractions on the list have their own lines (blank: instructions ring customer service, key 6 says its items)
  const added = parseAttractionTypes((await getSettings()).phoneAttractionTypes).filter((k) => k.startsWith("c")).map((key) => ({ key, label: key, instr: [] as string[], learn: "" }));
  for (const t of [...ATTRACTION_TYPES, ...added]) {
    const instr = String(form.get(`instr-${t.key}`) ?? "").split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
    const learn = String(form.get(`learn-${t.key}`) ?? "").trim();
    if (instr.length > MAX_INSTR_PARTS) back(`Not saved: ${t.label} has more than ${MAX_INSTR_PARTS} instruction recordings.`);
    for (const x of [...instr, ...(learn ? [learn] : [])]) if (!known(x)) back(`Not saved: "${x}" is not a recording slot (use a slot name from Hotline prompts, or leave it blank for today's line).`);
    const own: { instr?: string[]; learn?: string } = {};
    if (instr.length && instr.join(",") !== t.instr.join(",")) own.instr = instr;
    if (learn && learn !== t.learn) own.learn = learn;
    if (Object.keys(own).length) out[t.key] = own;
  }
  await saveSetting("phoneAttractionLines", Object.keys(out).length ? JSON.stringify(out) : "", owner.userId, "Phone settings: key 2 and key 6 recordings");
  revalidatePath("/admin/phone/settings");
  back("Saved. It is live from the next call.");
}

export async function undoAttractionLinesAction() {
  const owner = await requireOwner("/admin/phone/settings");
  const r = await undoLastSettingsChange(["phoneAttractionLines"], owner.userId, "Phone settings: key 2 and key 6 recordings");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change." : r.skipped.length ? "Not undone: it was changed again since." : "Nothing to undo yet.");
}

/* 9C item 23: the attractions themselves (phoneAttractionTypes): 1, 2, 3 and added categories, in key order. */
export async function saveAttractionTypesAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings");
  const list = [...new Set(String(form.get("phoneAttractionTypes") ?? "").split(/[\s,]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
  if (!list.length) back("Not saved: keep at least one attraction.");
  if (list.length > ATTRACTION_MAX) back(`Not saved: at most ${ATTRACTION_MAX} attractions.`);
  for (const k of list) {
    if (ATTRACTION_DEFAULT.includes(k)) continue;
    const id = /^c(\d{1,9})$/.exec(k)?.[1];
    const [c] = id ? await db.select().from(schema.categories).where(eq(schema.categories.id, Number(id))) : [];
    if (!c || !c.active) back(`Not saved: "${k}" is not 1, 2, 3 or an active category (c and its number, as listed).`);
  }
  const next = list.join("\n") === ATTRACTION_DEFAULT.join("\n") ? "" : list.join("\n");
  if (String((await getSettings()).phoneAttractionTypes ?? "") === next) back("Nothing changed.");
  await saveSetting("phoneAttractionTypes", next, owner.userId, "Phone settings: attractions on keys 2 and 6");
  revalidatePath("/admin/phone/settings");
  back("Saved.");
}

export async function undoAttractionTypesAction() {
  const owner = await requireOwner("/admin/phone/settings");
  const r = await undoLastSettingsChange(["phoneAttractionTypes"], owner.userId, "Phone settings: attractions on keys 2 and 6");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change." : r.skipped.length ? "Not undone: it was changed again since." : "Nothing to undo yet.");
}
