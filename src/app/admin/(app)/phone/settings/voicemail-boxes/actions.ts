"use server";

import { desc, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { isDbId } from "@/lib/db-id";
import { toE164 } from "@/lib/phone";
import { PROMPTS } from "@/lib/ivr/prompts";
import { getSettings, saveSetting } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { GREETING_FIELDS, SILENCE_MAX, SILENCE_MIN, VM_KEYS, parseVmBoxRules, type BoxRule, type VmBoxRules } from "@/lib/vm-box-rules";

/*
 * New plan 9C item 20 (Abraham, Dec 2, 2026): Phone > Voicemail Boxes. Owner only. The box's own row (name, on, length,
 * transcription, alert recipients) is saved with the row before it in the Activity log, so Undo can put it back; the
 * other choices are the vmBoxRules setting (settings history). Nothing is ever deleted: a removed box is hidden and off,
 * and its messages stay.
 */
const PAGE = "/admin/phone/settings/voicemail-boxes";
const back = (m: string, at = ""): never => redirect(`${PAGE}?${msgQuery(m)}${at}`);
const rulesNow = async () => parseVmBoxRules((await getSettings()).vmBoxRules);
const saveRules = (r: VmBoxRules, userId: number | null | undefined) =>
  saveSetting("vmBoxRules", Object.keys(r.boxes).length || Object.keys(r.keys).length ? JSON.stringify(r) : "", userId);
const PAGE_ACTIONS = ["voicemail_box.boxes_page_saved", "voicemail_box.keys_saved", "voicemail_box.added", "voicemail_box.removed", "voicemail_box.brought_back"];
/** One logged save: the box row and the box choices from before it (Undo puts them back). */
const logSave = (userId: number | null | undefined, action: string, boxId: number | null, before: Record<string, unknown>, after: Record<string, unknown>) =>
  db.insert(schema.auditLog).values({ userId: userId ?? null, action, entityType: "voicemail_box", entityId: boxId ? String(boxId) : "keys", before, after });
/** Main and the delivery-instructions box are used by the phone itself: they can be switched off, never removed. */
const fixedBox = (b: { isMain: boolean; extensionKey: string | null }) => b.isMain || b.extensionKey === "directions";

export async function saveVmBoxAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings/voicemail-boxes");
  const id = Number(form.get("id"));
  if (!isDbId(id)) return back("That box is not on the list.");
  const [box] = await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.id, id)).limit(1);
  if (!box || box.ownerUserId) return back("That box is not on the list.");
  const at = `#box-${id}`;
  // every value is checked before anything is saved
  const lines = (k: string) => String(form.get(k) || "").split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
  const phonesIn = lines("notifySms");
  const phones = phonesIn.map((p) => toE164(p));
  if (phones.some((p) => !p)) back("Each alert text number must be a 10-digit phone number, one per line.", at);
  const emails = lines("notifyEmail");
  if (emails.some((e) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))) back("Each alert email must be a full email address, one per line.", at);
  const len = Number(form.get("maxLengthSec"));
  if (!(Number.isInteger(len) && len >= 10 && len <= 600)) back("Longest message: a whole number of seconds from 10 to 600.", at);
  const silRaw = String(form.get("silence") ?? "").trim();
  const sil = Number(silRaw);
  if (silRaw && !(Number.isInteger(sil) && sil >= SILENCE_MIN && sil <= SILENCE_MAX)) back(`Silence: a whole number of seconds from ${SILENCE_MIN} to ${SILENCE_MAX}, or blank for the phone timer.`, at);
  const rule: BoxRule = {};
  for (const f of GREETING_FIELDS) {
    const v = String(form.get(f) ?? "").trim();
    if (!v || v === "none") continue;
    if (!(v in PROMPTS)) back(`"${v}" is not a recording slot (use a slot name from Hotline prompts, or leave it blank for today's greeting).`, at);
    rule[f] = v;
  }
  const name = String(form.get("name") ?? "").trim();
  const renamable = !box.extensionKey || box.extensionKey === "directions";
  if (renamable && (!name || name.length > 60)) back("The box needs a name of 1 to 60 letters.", at);
  const reRaw = String(form.get("restarts") ?? "").trim();
  const re = Number(reRaw);
  if (reRaw && !(Number.isInteger(re) && re >= 0 && re <= 10)) back("Greeting restarts: a whole number from 0 to 10, or blank for the phone timer.", at);
  if (reRaw) rule.restarts = re;
  if (silRaw) rule.silence = sil;
  if (form.get("mp3Email") !== "on") rule.mp3Email = false;
  const mp3Text = String(form.get("mp3Text") ?? "");
  if (mp3Text === "on") rule.mp3Text = true;
  if (mp3Text === "off") rule.mp3Text = false;
  if (form.get("reviewShown") === "1" && form.get("review") !== "on") rule.review = false; // P83: the review menu after pound (on, decided)
  const rules = await rulesNow();
  if (rules.boxes[String(id)]?.removed) rule.removed = true;
  const after = {
    ...(renamable ? { name } : {}),
    enabled: form.get("enabled") === "on",
    transcribe: form.get("transcribe") === "on",
    maxLengthSec: len,
    notifySms: phones as string[],
    notifyEmail: emails,
  };
  const before = { name: box.name, enabled: box.enabled, transcribe: box.transcribe, maxLengthSec: box.maxLengthSec, notifySms: box.notifySms, notifyEmail: box.notifyEmail, rules: String((await getSettings()).vmBoxRules ?? "") };
  await db.update(schema.voicemailBoxes).set(after).where(eq(schema.voicemailBoxes.id, id));
  await logSave(owner.userId, "voicemail_box.boxes_page_saved", id, before, after);
  if (Object.keys(rule).length) rules.boxes[String(id)] = rule;
  else delete rules.boxes[String(id)];
  await saveRules(rules, owner.userId);
  revalidatePath(PAGE);
  back("Saved.", at);
}

export async function saveVmKeysAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings/voicemail-boxes");
  const rules = await rulesNow();
  const ids = new Set((await db.select({ id: schema.voicemailBoxes.id }).from(schema.voicemailBoxes)).map((r) => r.id));
  const keys: Record<string, number> = {};
  for (const k of VM_KEYS) {
    const v = String(form.get(`key-${k}`) ?? "");
    if (!v) continue;
    const id = Number(v);
    if (!ids.has(id)) back(`Key ${k}: that box is not on the list.`, "#keys");
    keys[k] = id;
  }
  await logSave(owner.userId, "voicemail_box.keys_saved", null, { rules: String((await getSettings()).vmBoxRules ?? "") }, { keys });
  rules.keys = keys;
  await saveRules(rules, owner.userId);
  revalidatePath(PAGE);
  back("Saved.", "#keys");
}

export async function addVmBoxAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings/voicemail-boxes");
  const name = String(form.get("name") ?? "").trim();
  if (!name || name.length > 60) back("Give the new box a name of 1 to 60 letters.", "#add");
  const main = await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.isMain, true)).limit(1);
  const [row] = await db
    .insert(schema.voicemailBoxes)
    .values({ name, transcribe: false, maxLengthSec: main[0]?.maxLengthSec ?? 120, notifySms: main[0]?.notifySms ?? [], notifyEmail: main[0]?.notifyEmail ?? [] })
    .returning();
  await logSave(owner.userId, "voicemail_box.added", row.id, {}, { name });
  revalidatePath(PAGE);
  back(`Added "${name}". Choose which key uses it under Keys.`, `#box-${row.id}`);
}

export async function removeVmBoxAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings/voicemail-boxes");
  const id = Number(form.get("id"));
  const bring = form.get("bringBack") === "1";
  if (!isDbId(id)) return back("That box is not on the list.");
  const [box] = await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.id, id)).limit(1);
  if (!box || box.ownerUserId) return back("That box is not on the list.");
  if (fixedBox(box)) back("The Main box and the delivery instructions box are used by the phone, so they cannot be removed. Switch them off instead.", `#box-${id}`);
  const rules = await rulesNow();
  const r = { ...rules.boxes[String(id)] };
  if (bring) delete r.removed;
  else r.removed = true;
  if (Object.keys(r).length) rules.boxes[String(id)] = r;
  else delete rules.boxes[String(id)];
  // a removed box is switched off (its messages stay); keys pointing at it go back to their own box
  if (!bring) for (const [k, v] of Object.entries(rules.keys)) if (v === id) delete rules.keys[k];
  const before = { enabled: box.enabled, rules: String((await getSettings()).vmBoxRules ?? "") };
  await db.update(schema.voicemailBoxes).set({ enabled: bring ? box.enabled : false }).where(eq(schema.voicemailBoxes.id, id));
  await logSave(owner.userId, bring ? "voicemail_box.brought_back" : "voicemail_box.removed", id, before, { enabled: bring ? box.enabled : false });
  await saveRules(rules, owner.userId);
  revalidatePath(PAGE);
  back(bring ? `"${box.name}" is back on the list (switch it on when you want it used).` : `"${box.name}" removed from the list and switched off. Its messages are kept.`);
}

/**
 * Rule R6: undo the last save on this page, one save at a time (press again to step back further): the box row and the
 * box choices as they were before that save. An added box cannot be deleted (no data is ever deleted): undoing its
 * adding removes it from the list and switches it off.
 */
export async function undoVmBoxesAction() {
  const owner = await requireOwner("/admin/phone/settings/voicemail-boxes");
  const rows = await db
    .select()
    .from(schema.auditLog)
    .where(inArray(schema.auditLog.entityType, ["voicemail_box", "voicemail_box_undo"]))
    .orderBy(desc(schema.auditLog.id))
    .limit(200);
  const undone = new Set(rows.filter((r) => r.entityType === "voicemail_box_undo").map((r) => Number(r.entityId)));
  const last = rows.find((r) => r.entityType === "voicemail_box" && PAGE_ACTIONS.includes(r.action) && !undone.has(r.id));
  if (!last) back("Nothing to undo yet.");
  const b = (last!.before ?? {}) as Record<string, unknown>;
  const boxId = Number(last!.entityId);
  if (isDbId(boxId)) {
    const set: Partial<typeof schema.voicemailBoxes.$inferInsert> = {};
    if (typeof b.name === "string") set.name = b.name;
    if (typeof b.enabled === "boolean") set.enabled = b.enabled;
    if (typeof b.transcribe === "boolean") set.transcribe = b.transcribe;
    if (typeof b.maxLengthSec === "number") set.maxLengthSec = b.maxLengthSec;
    if (Array.isArray(b.notifySms)) set.notifySms = b.notifySms as string[];
    if (Array.isArray(b.notifyEmail)) set.notifyEmail = b.notifyEmail as string[];
    if (last!.action === "voicemail_box.added") set.enabled = false;
    if (Object.keys(set).length) await db.update(schema.voicemailBoxes).set(set).where(eq(schema.voicemailBoxes.id, boxId));
  }
  if (typeof b.rules === "string") await saveSetting("vmBoxRules", b.rules, owner.userId, "Voicemail Boxes page: undo");
  if (last!.action === "voicemail_box.added") {
    const rules = await rulesNow();
    rules.boxes[String(boxId)] = { ...rules.boxes[String(boxId)], removed: true };
    await saveRules(rules, owner.userId);
  }
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "voicemail_box.undo", entityType: "voicemail_box_undo", entityId: String(last!.id), before: last!.after as never, after: last!.before as never });
  revalidatePath(PAGE);
  back("Undone: the last change on this page.");
}
