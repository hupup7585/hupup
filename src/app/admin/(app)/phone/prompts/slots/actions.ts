"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { confirmSlot, markRecorded, slotsWithStatus, unconfirmSlot } from "@/lib/slot-status";
import { addCustomSlot, addCustomSlots, deleteCustomSlot, renameCustomSlot } from "@/lib/custom-slots";

type R = { ok: boolean; message: string };
const done = (message: string): R => (revalidatePath("/admin/phone/prompts/slots"), { ok: true, message });

/** Abraham confirms the exact text of a slot (every comma, period and exclamation mark). Owner only. Audited. */
export async function confirmSlotAction(key: string): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts/slots");
  try {
    await confirmSlot(key, s.userId);
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  await db.insert(schema.auditLog).values({ userId: s.userId, action: "recording_slot.confirmed", entityType: "recording_slot", entityId: key });
  return done("Confirmed. Hark can record this exact text now.");
}

/** Undo a confirm made by mistake (Abraham, Nov 19, 2026). Owner only. Audited. */
export async function unconfirmSlotAction(key: string): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts/slots");
  await unconfirmSlot(key);
  await db.insert(schema.auditLog).values({ userId: s.userId, action: "recording_slot.unconfirmed", entityType: "recording_slot", entityId: key });
  return done("Confirm undone. This text is waiting for Abraham again.");
}

export async function markRecordedAction(key: string): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts/slots");
  try {
    await markRecorded(key, s.userId);
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  return done("Marked recorded. Upload it when ready.");
}

/**
 * The old final switch ("Achird for the whole line"). P24 (Abraham, Dec 3, 2026, 9:50 PM ET): the hotline voice is Puck
 * forever and Achird is never used, so it can no longer be turned on; turning it off still works. Owner only.
 */
export async function achirdSwitchAction(on: boolean): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts/slots");
  if (on) return { ok: false, message: "Achird cannot be turned on: it is not used (Abraham, Dec 3). The hotline voice is Puck. Nothing changed." };
  await saveSetting("achirdWholeLine", on, s.userId);
  await db.insert(schema.auditLog).values({ userId: s.userId, action: on ? "voice.achird_whole_line_on" : "voice.achird_whole_line_off", entityType: "settings", entityId: "achirdWholeLine" });
  return done(on ? "Achird for the whole line is on." : "Achird for the whole line is off. Lines without a recording use Puck.");
}

/** Option B: Google speaks the changing parts (in Puck, P24: Achird is never used). Owner only, default off. It costs money once on. */
export async function googleLiveSwitchAction(on: boolean, confirm?: { code: string; typed: string }): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts/slots");
  if (on && !process.env.GOOGLE_TTS_API_KEY) return { ok: false, message: "GOOGLE_TTS_API_KEY is not in Vercel, so this can't be turned on yet." };
  // Hark's review item 9: with the safety check on, turning it on needs a fresh code and the typed words
  const { getSettings } = await import("@/lib/settings");
  const { sensitiveRefusal } = await import("@/lib/switch-guard");
  const was = (await getSettings()).googleLiveVoice;
  const form = new Map<string, string>([["switchCode", confirm?.code ?? ""], ["switchTyped", confirm?.typed ?? ""]]);
  const refusal = await sensitiveRefusal(s.userId ?? null, "googleLiveVoice", on && !was, form);
  if (refusal) return { ok: false, message: `Not turned on. ${refusal}` };
  await saveSetting("googleLiveVoice", on, s.userId);
  await db.insert(schema.auditLog).values({ userId: s.userId, action: on ? "voice.google_live_on" : "voice.google_live_off", entityType: "settings", entityId: "googleLiveVoice" });
  return done(on ? "Google voice (Puck) for the changing parts is on." : "Google voice (Puck) for the changing parts is off.");
}

/**
 * M3 alternative (Dec 3, 2026): the Make Recording switch. Owner only, off by default. It costs money (Google voice), so
 * turning it on needs the Google key and, with the safety check on, a fresh code and the typed words. Off is never blocked.
 */
export async function makeRecordingSwitchAction(on: boolean, confirm?: { code: string; typed: string }): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts/slots");
  if (s.role !== "owner") return { ok: false, message: "Only the Owner can switch Make Recording." };
  if (on && !process.env.GOOGLE_TTS_API_KEY) return { ok: false, message: "GOOGLE_TTS_API_KEY is not in Vercel, so this can't be turned on yet." };
  const { getSettings } = await import("@/lib/settings");
  const { sensitiveRefusal } = await import("@/lib/switch-guard");
  const was = (await getSettings()).makeRecordingOn;
  const form = new Map<string, string>([["switchCode", confirm?.code ?? ""], ["switchTyped", confirm?.typed ?? ""]]);
  const refusal = await sensitiveRefusal(s.userId ?? null, "makeRecordingOn", on && !was, form);
  if (refusal) return { ok: false, message: `Not turned on. ${refusal}` };
  await saveSetting("makeRecordingOn", on, s.userId);
  await db.insert(schema.auditLog).values({ userId: s.userId, action: on ? "voice.make_recording_on" : "voice.make_recording_off", entityType: "settings", entityId: "makeRecordingOn" });
  return done(on ? "Make Recording is on. Each confirmed slot shows the button." : "Make Recording is off.");
}

/** M3 alternative: make one slot's recording with the Google voice. It waits on the slot for Use This One. Owner only. */
export async function makeSlotRecordingAction(key: string): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts/slots");
  if (s.role !== "owner") return { ok: false, message: "Only the Owner can make a recording." };
  const { makeSlotRecording } = await import("@/lib/make-recording");
  const r = await makeSlotRecording(key, s.userId ?? null);
  if (!r.ok) return r;
  return done("Made. Listen to it below; it plays on the phone only after you press Use This One.");
}

/** M4 alternative (Dec 3, 2026): the voice for one slot (Default = today, Puck, Achird only with the paid Google voice on). */
export async function setSlotVoiceAction(key: string, choice: string): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts/slots");
  if (s.role !== "owner") return { ok: false, message: "Only the Owner can choose a slot's voice." };
  const { setSlotVoice } = await import("@/lib/slot-voices");
  const r = await setSlotVoice(key, choice, s.userId ?? null);
  if (!r.ok) return r;
  await db.insert(schema.auditLog).values({ userId: s.userId, action: "recording_slot.voice", entityType: "recording_slot", entityId: key, after: { voice: choice } });
  return done(r.message);
}

/** Add a new slot (Abraham, Nov 23, 2026). Audited. A duplicate lookup key warns and is not saved. */
export async function addSlotAction(form: FormData): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts/slots");
  const existing = (await slotsWithStatus()).map((x) => ({ key: x.key, group: x.group }));
  const input = { name: String(form.get("name") || ""), group: String(form.get("group") || ""), text: String(form.get("text") || ""), lookup: String(form.get("lookup") || ""), plays: String(form.get("plays") || "") };
  const r = await addCustomSlot(input, existing, s.userId);
  if (!r.ok) return { ok: false, message: r.message };
  await db.insert(schema.auditLog).values({ userId: s.userId, action: "recording_slot.added", entityType: "recording_slot", entityId: r.key, after: input });
  return done("Saved");
}

/** Many slots from a CSV (name, group, exact text, key). Good rows are saved; problem rows are listed. */
export async function addSlotsCsvAction(form: FormData): Promise<R & { added?: number; problems?: { line: number; message: string }[] }> {
  const s = await requireOwner("/admin/phone/prompts/slots");
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { ok: false, message: "Choose the CSV file first." };
  const { parseCsv } = await import("@/lib/books");
  const all = parseCsv((await file.text()).replace(/^\uFEFF/, "")).filter((r) => r.some((c) => c.trim()));
  const head = (all[0] ?? []).map((c) => c.trim().toLowerCase());
  const body = head[0]?.includes("name") ? all.slice(1) : all;
  const rows = body.map(([name = "", group = "", text = "", lookup = "", plays = ""]) => ({ name, group, text, lookup, plays }));
  const existing = (await slotsWithStatus()).map((x) => ({ key: x.key, group: x.group }));
  const r = await addCustomSlots(rows, existing, s.userId);
  await db.insert(schema.auditLog).values({ userId: s.userId, action: "recording_slot.added_csv", entityType: "recording_slot", entityId: "csv", after: { added: r.added, problems: r.problems.length } });
  revalidatePath("/admin/phone/prompts/slots");
  return { ok: r.added > 0 || !r.problems.length, message: `Saved ${r.added} slots.${r.problems.length ? ` ${r.problems.length} rows were not saved.` : ""}`, added: r.added, problems: r.problems.slice(0, 50) };
}

export async function renameSlotAction(key: string, name: string): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts/slots");
  // New plan 3F items 3 and 5: a slot added in Admin keeps its own name; every other slot gets an Admin name over its
  // built name (the code name, words and recordings never change). An empty name puts the built name back.
  const { customSlotList } = await import("@/lib/custom-slots");
  if ((await customSlotList()).some((c) => c.key === key)) {
    const r = await renameCustomSlot(key, name, s.userId);
    if (!r.ok) return r;
    await db.insert(schema.auditLog).values({ userId: s.userId, action: "recording_slot.renamed", entityType: "recording_slot", entityId: key, after: { name } });
    return done("Saved");
  }
  const { setSlotName } = await import("@/lib/slot-names");
  const r = await setSlotName(key, name, s.userId);
  if (!r.ok) return r;
  await db.insert(schema.auditLog).values({ userId: s.userId, action: "recording_slot.renamed", entityType: "recording_slot", entityId: key, before: { name: r.before }, after: { name: name.trim() || null } });
  return done(r.message);
}

/** Owner only, after the Are you sure check in the page. */
export async function deleteSlotAction(key: string): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts/slots");
  if (s.role !== "owner") return { ok: false, message: "Only the Owner can retire a slot." };
  // Extra check HP8 (Nov 27, 2026): a slot a phone screen still uses (a line, an added line or a "play" key, live or in
  // the draft) can't be deleted; the next Publish would be refused until it was found
  const { draftEditor, liveEditor } = await import("@/lib/screen-drafts");
  const usedIn = [["the live phone screens", await liveEditor()], ["the draft phone screens", await draftEditor()]]
    .filter(([, e]) => e && JSON.stringify(e).includes(JSON.stringify(key)))
    .map(([where]) => where as string);
  if (usedIn.length) return { ok: false, message: `This slot is still used in ${usedIn.join(" and ")}. Take it off the screens first (Phone > Screens), then retire it.` };
  const r = await deleteCustomSlot(key, s.userId);
  if (!r.ok) return r;
  await db.insert(schema.auditLog).values({ userId: s.userId, action: "recording_slot.retired", entityType: "recording_slot", entityId: key });
  return done("Retired");
}

/**
 * The text of a rental name slot (Hark for Abraham, Nov 27, 2026: "6 laser guns" for the item "Only 6 laser guns").
 * Only the slot's text changes (what Hark records and Abraham confirms); the rental's name on the website, in Admin and
 * in the phone's key logic stays as it is. A changed text goes back to "Waiting for Abraham". Owner only.
 */
export async function setNameSlotTextAction(key: string, text: string): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts/slots");
  if (!/^item:\d+(:plural)?$/.test(key)) return { ok: false, message: "Only a rental name slot's text can be changed here." };
  const t = text.trim().slice(0, 120);
  const { spokenContraction, NO_CONTRACTIONS_MESSAGE } = await import("@/lib/no-contractions");
  if (t && (await spokenContraction(t))) return { ok: false, message: NO_CONTRACTIONS_MESSAGE };
  await db
    .insert(schema.voicePrompts)
    .values({ key, text: t || null, updatedBy: s.userId ?? null })
    .onConflictDoUpdate({ target: schema.voicePrompts.key, set: { text: t || null, updatedAt: new Date(), updatedBy: s.userId ?? null } });
  await db.insert(schema.auditLog).values({ userId: s.userId, action: "recording_slot.text", entityType: "recording_slot", entityId: key, after: { text: t || null } });
  return done(t ? "Saved. The slot shows the new text; Abraham confirms it before Hark uploads." : "Saved. The slot shows the rental's name again.");
}

/** The settings spoken inside recordings (Abraham, Nov 27, 2026): "source | name = slot, slot" per line. Owner only. */
export async function saveRecordingLinksAction(form: FormData) {
  const s = await requireOwner("/admin/phone/prompts/slots");
  const lines = String(form.get("links") ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const links = lines
    .map((l) => {
      const [left, right = ""] = l.split("=");
      const [source, label] = left.split("|").map((x) => x.trim());
      return { source, label: label || source, slots: right.split(",").map((x) => x.trim()).filter(Boolean) };
    })
    .filter((l) => /^(setting:[A-Za-z0-9]+|product:[^:]+:\d+)$/.test(l.source) && l.slots.length);
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("recordingLinks", JSON.stringify(links), s.userId);
  await db.insert(schema.auditLog).values({ userId: s.userId, action: "recording_links.saved", entityType: "settings", entityId: "recordingLinks", after: { count: links.length } });
  revalidatePath("/admin/phone/prompts/slots");
}

/** New plan 3F item 4: change the words of a slot added in Admin (not while a phone screen uses it). Owner only, logged. */
export async function setCustomSlotTextAction(key: string, text: string): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts/slots");
  const { draftEditor, liveEditor } = await import("@/lib/screen-drafts");
  const usedIn = [["the live phone screens", await liveEditor()], ["the draft phone screens", await draftEditor()]]
    .filter(([, e]) => e && JSON.stringify(e).includes(JSON.stringify(key)))
    .map(([where]) => where as string);
  if (usedIn.length) return { ok: false, message: `Not saved. This slot is used in ${usedIn.join(" and ")}, so callers would hear new words before they are approved. Add a new slot with the new words instead, or take this one off the screens first.` };
  const { setCustomSlotText } = await import("@/lib/custom-slots");
  const r = await setCustomSlotText(key, text, s.userId);
  if (!r.ok) return r;
  await db.insert(schema.auditLog).values({ userId: s.userId, action: "recording_slot.text", entityType: "recording_slot", entityId: key, after: { text: text.trim() } });
  return done(r.message);
}
