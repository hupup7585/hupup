"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { saveSetting } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { undoLastSettingsChange } from "@/lib/undo-settings";
import { PROMPTS } from "@/lib/ivr/prompts";
import { ATTRACTION_TYPES, MAX_INSTR_PARTS, type AttractionLines } from "@/lib/attraction-lines";

/* New plan 9C item 23 (Abraham, Dec 2, 2026): key 2 and key 6 recordings per attraction type. Owner only; every slot is
   checked before anything is saved; in the settings history; Undo on the page. A line the same as today's is not kept. */
const back = (m: string): never => redirect(`/admin/phone/settings?${msgQuery(m, "am")}#attractions`);
const known = (v: string) => v in PROMPTS;

export async function saveAttractionLinesAction(form: FormData) {
  const owner = await requireOwner();
  const out: AttractionLines = {};
  for (const t of ATTRACTION_TYPES) {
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
  const owner = await requireOwner();
  const r = await undoLastSettingsChange(["phoneAttractionLines"], owner.userId, "Phone settings: key 2 and key 6 recordings");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change." : r.skipped.length ? "Not undone: it was changed again since." : "Nothing to undo yet.");
}
