import { liveHallSlots } from "@/lib/ivr/hall-slots";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { allSlots, type Slot } from "@/lib/recording-slots";
import { customSlots } from "@/lib/custom-slots";

/**
 * Recording slot status (Abraham, Nov 15, 2026):
 *   Waiting for Abraham -> Confirmed (he confirmed this exact text) -> Recorded (Hark marked it recorded)
 *   -> Uploaded (a recording of it is uploaded). A text that changes after confirming goes back to Waiting.
 * Nothing can be uploaded for a slot until its exact text is Confirmed.
 */
export type SlotStatus = "waiting" | "confirmed" | "recorded" | "uploaded";
export const STATUS_WORDS: Record<SlotStatus, string> = { waiting: "Waiting for Abraham", confirmed: "Confirmed", recorded: "Recorded", uploaded: "Uploaded" };

export async function catalogItems() {
  return (await db.select({ id: schema.products.id, name: schema.products.name, active: schema.products.active }).from(schema.products).orderBy(asc(schema.products.id)))
    .filter((p) => p.active)
    .map((p) => ({ id: p.id, name: (p.name || "").trim() }))
    .filter((p) => p.name);
}

/**
 * Split recordings (Abraham, Nov 29, 2026, 3:40 PM, option B): the pieces a line plays when a changed setting made its
 * words wrong and the Owner picked "Split recordings". The declared ones are always listed (so Hark can record them
 * ahead, e.g. "within the next" and "minutes" for the payment-link line); a line split around its value is listed
 * while it is flagged.
 */
export async function splitSlots(): Promise<Slot[]> {
  const { SPLIT_LINES, splitParts } = await import("@/lib/recording-flag-play");
  const out = new Map<string, Slot>();
  const add = (line: string, key: string, text: string) => out.set(key, { key, kind: "piece", group: "Split recordings", label: `Split recording (for ${line}): ${text}`, text });
  for (const [line, d] of Object.entries(SPLIT_LINES)) for (const p of d.parts) if ("key" in p) add(line, p.key, p.text);
  try {
    const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, "recordingFlags")).limit(1);
    const raw = row?.value ?? "[]";
    const flags = (typeof raw === "string" ? JSON.parse(raw) : raw) as { slot: string; oldWords?: string | null; newWords?: string | null; source?: string; toRaw?: string; to?: string }[];
    for (const f of Array.isArray(flags) ? flags : []) {
      if (SPLIT_LINES[f.slot]) continue;
      for (const p of splitParts(f.slot, f.oldWords, f.newWords, f.source, f.toRaw ?? f.to) ?? []) if ("key" in p) add(f.slot, p.key, p.text);
    }
  } catch {
    // no flags
  }
  return [...out.values()];
}

/** The Admin text of each edited line (Hotline prompts), so the list shows what plays. */
async function editedTexts(): Promise<Record<string, string | null>> {
  // Hark's check (Nov 30, 2026, 5:10 PM ET): Admin wording saved before the code's words changed is not what plays
  const { rerecordFrom } = await import("@/lib/ivr/prompts");
  return Object.fromEntries(
    (await db.select({ key: schema.voicePrompts.key, text: schema.voicePrompts.text, at: schema.voicePrompts.updatedAt }).from(schema.voicePrompts)).map((r) => {
      const changed = rerecordFrom(r.key);
      return [r.key, changed && r.at && r.at.getTime() < changed.getTime() ? null : r.text];
    }),
  );
}

export async function slotsWithStatus(): Promise<(Slot & { status: SlotStatus; uploads: number; playing: boolean; liveRecordingId: number | null })[]> {
  const slots = allSlots(await catalogItems(), await editedTexts(), [...(await customSlots()), ...(await splitSlots()), ...(await liveHallSlots())]);
  const rows = new Map((await db.select().from(schema.recordingSlots)).map((r) => [r.key, r]));
  const recs = await db.select({ key: schema.promptRecordings.promptKey, source: schema.promptRecordings.source, complete: schema.promptRecordings.complete }).from(schema.promptRecordings);
  // Hark's check (Nov 30, 2026, 5:10 PM ET, B3): a recording made before the line's words changed (RERECORD_FROM) is not
  // played (the live voice says the new words), so the row must not say it plays
  const { rerecordFrom } = await import("@/lib/ivr/prompts");
  const recAt = new Map((await db.select({ id: schema.promptRecordings.id, at: schema.promptRecordings.createdAt }).from(schema.promptRecordings)).map((r) => [r.id, r.at]));
  const liveRec = new Map(
    (await db.select({ key: schema.voicePrompts.key, rec: schema.voicePrompts.recordingId }).from(schema.voicePrompts))
      .filter((v) => {
        if (!v.rec) return false;
        const changed = rerecordFrom(v.key);
        const at = recAt.get(v.rec);
        return !(changed && at && at.getTime() < changed.getTime());
      })
      .map((v) => [v.key, v.rec!]),
  );
  return slots.map((s) => {
    const r = rows.get(s.key);
    const confirmed = Boolean(r?.confirmedText && r.confirmedText === s.text);
    const uploads = recs.filter((x) => x.key === s.key && x.complete && x.source === "upload").length;
    const status: SlotStatus = !confirmed ? "waiting" : uploads ? "uploaded" : r?.recordedAt ? "recorded" : "confirmed";
    return { ...s, status, uploads, playing: liveRec.has(s.key), liveRecordingId: liveRec.get(s.key) ?? null };
  });
}

/** Every slot as Admin lists it now (lines, pieces, words, items, custom and split slots). */
export async function currentSlots(): Promise<Slot[]> {
  return allSlots(await catalogItems(), await editedTexts(), [...(await customSlots()), ...(await splitSlots()), ...(await liveHallSlots())]);
}

export async function findSlot(key: string): Promise<Slot | null> {
  return allSlots(await catalogItems(), await editedTexts(), [...(await customSlots()), ...(await splitSlots()), ...(await liveHallSlots())]).find((s) => s.key === key) ?? null;
}

/** Abraham confirms the exact text (with every comma, period and exclamation mark). Owner only (checked by the caller). */
export async function confirmSlot(key: string, userId: number | null) {
  const s = await findSlot(key);
  if (!s) throw new Error("That recording slot doesn't exist.");
  await db
    .insert(schema.recordingSlots)
    .values({ key, confirmedText: s.text, confirmedAt: new Date(), confirmedBy: userId, recordedAt: null })
    .onConflictDoUpdate({ target: schema.recordingSlots.key, set: { confirmedText: s.text, confirmedAt: new Date(), confirmedBy: userId, recordedAt: null } });
}

/** Undo a confirm made by mistake: the slot goes back to Waiting for Abraham. Owner only (checked by the caller). */
export async function unconfirmSlot(key: string) {
  await db.delete(schema.recordingSlots).where(eq(schema.recordingSlots.key, key));
}

export async function markRecorded(key: string, userId: number | null) {
  if (!(await isConfirmed(key))) throw new Error("Record a line only after Abraham confirms its exact text.");
  await db.update(schema.recordingSlots).set({ recordedAt: new Date(), recordedBy: userId }).where(eq(schema.recordingSlots.key, key));
}

export async function isConfirmed(key: string): Promise<boolean> {
  const s = await findSlot(key);
  if (!s) return false;
  const [r] = await db.select().from(schema.recordingSlots).where(eq(schema.recordingSlots.key, key)).limit(1);
  return Boolean(r?.confirmedText && r.confirmedText === s.text);
}
