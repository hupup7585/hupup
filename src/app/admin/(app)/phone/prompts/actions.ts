"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { PROMPTS, type PromptKey } from "@/lib/ivr/prompts";
import { PromptError, approveDraft, discardDraft, restoreVersion, saveDraft } from "@/lib/prompt-versions";
import { approvePrompt, getRecording, makeGoogleRecording, saveRecordingChunk, startRecordingUpload, chooseGoogleVoice, chooseRecording } from "@/lib/prompt-recordings";

/** Edit (Abraham, Nov 13, 2026): saves a new draft "Waiting for approval"; the live wording keeps playing. */
export async function savePromptAction(key: string, text: string): Promise<{ ok: boolean; message: string }> {
  // M1 alternative (Dec 3, 2026): with the Owner's switch on, a Secretary may save a draft too (never approve it)
  const { s } = await (await import("@/lib/prompt-drafters")).promptsAccess();
  // Spoken lines: no contractions, straight or curly apostrophes (Hark's review item 12); texts and emails are not spoken
  const { PROMPTS } = await import("@/lib/ivr/prompts");
  const def = (PROMPTS as Record<string, { message?: boolean }>)[key];
  const { spokenContraction, NO_CONTRACTIONS_MESSAGE } = await import("@/lib/no-contractions");
  if (def && !def.message && (await spokenContraction(text))) return { ok: false, message: NO_CONTRACTIONS_MESSAGE };
  try {
    await saveDraft(key, text, s.userId);
  } catch (e) {
    return { ok: false, message: e instanceof PromptError ? e.message : "Something went wrong. Nothing was saved." };
  }
  revalidatePath("/admin/phone/prompts");
  return { ok: true, message: "Saved as a draft, waiting for approval. The live line keeps playing until you approve it." };
}

export async function approveDraftAction(versionId: number): Promise<{ ok: boolean; message: string }> {
  const s = await requireOwner("/admin/phone/prompts");
  const noWords = await (await import("@/lib/staff-perms")).actionRefusal(s, "action:approveWording"); // deep check A-01: the Approve Wording tick
  if (noWords) return { ok: false, message: noWords };
  try {
    const r = await approveDraft(versionId, s.userId);
    revalidatePath("/admin/phone/prompts");
    // Extra check HP7 (Nov 27, 2026): an uploaded recording on this line keeps playing the old words; say so
    if (r.hasUpload) return { ok: true, message: "Approved. Your uploaded recording on this line still plays (with the old words) until you upload a new one or switch the line back to the Google voice." };
    return { ok: true, message: r.recorded ? "Approved and live, with a new Google voice recording." : "Approved and live now (live Google voice)." };
  } catch (e) {
    return { ok: false, message: e instanceof PromptError ? e.message : "Something went wrong. Nothing changed." };
  }
}

export async function discardDraftAction(versionId: number): Promise<{ ok: boolean; message: string }> {
  const s = await requireOwner("/admin/phone/prompts");
  try {
    await discardDraft(versionId, s.userId);
  } catch (e) {
    return { ok: false, message: e instanceof PromptError ? e.message : "Something went wrong." };
  }
  revalidatePath("/admin/phone/prompts");
  return { ok: true, message: "Draft set aside (kept in the history). The live line is unchanged." };
}

export async function restoreVersionAction(versionId: number): Promise<{ ok: boolean; message: string }> {
  const s = await requireOwner("/admin/phone/prompts");
  try {
    await restoreVersion(versionId, s.userId);
  } catch (e) {
    return { ok: false, message: e instanceof PromptError ? e.message : "Something went wrong. Nothing changed." };
  }
  revalidatePath("/admin/phone/prompts");
  return { ok: true, message: "That version is live again." };
}

type R = { ok: boolean; message: string };

async function log(userId: number | null, action: string, key: string, after: Record<string, unknown>) {
  await db.insert(schema.auditLog).values({ userId, action, entityType: "voice_prompt", entityId: key, after });
}

/** Upload recording (Abraham, Phone Recordings): open an upload, then send the file in pieces. */
export async function startRecordingAction(key: string, fileName: string, size: number): Promise<R & { id?: number }> {
  const s = await requireOwner("/admin/phone/prompts");
  try {
    const r = await startRecordingUpload(key, fileName, size, s.userId);
    return { ok: true, message: "", id: r.id };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export async function recordingChunkAction(form: FormData): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts");
  try {
    const id = Number(form.get("id"));
    const idx = Number(form.get("idx"));
    const last = form.get("last") === "1";
    const file = form.get("data") as Blob | null;
    if (!file) return { ok: false, message: "That piece of the file didn't arrive." };
    const r = await saveRecordingChunk(id, idx, Buffer.from(await file.arrayBuffer()), last, s.userId);
    if (r.complete) {
      const rec = await getRecording(id);
      await log(s.userId, "voice_prompt.recording_uploaded", rec?.promptKey ?? "", { recordingId: id, fileName: rec?.fileName, sizeBytes: rec?.sizeBytes });
      revalidatePath("/admin/phone/prompts");
      revalidatePath("/admin/phone/prompts/slots"); // the Recording text list shows it too, with Use this one (Nov 20, 2026)
      // M5 alternative: the automatic check (Owner switch, off by default) found a problem; the file is kept
      if (r.warning) return { ok: true, message: `Uploaded, but the automatic check found a problem: ${r.warning}` };
      return { ok: true, message: "Uploaded. It is waiting for you: listen to it below, then press Use this one to put it on the line." };
    }
    return { ok: true, message: "" };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export async function selectRecordingAction(key: string, id: number): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts");
  try {
    await chooseRecording(key, id, s.userId);
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  await log(s.userId, "voice_prompt.recording_used", key, { recordingId: id });
  // a recording made after the value changed: no longer flagged (an older one keeps the flag, extra check HP6)
  const { getRecording } = await import("@/lib/prompt-recordings");
  const chosen = await getRecording(id);
  await (await import("@/lib/recording-flags")).clearRecordingFlag(key, s.userId, chosen?.createdAt ?? null);
  revalidatePath("/admin/phone/prompts");
  revalidatePath("/admin/phone/prompts/slots");
  return { ok: true, message: "Callers hear this recording now." };
}

export async function googleVoiceAction(key: string): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts");
  await chooseGoogleVoice(key, s.userId);
  await log(s.userId, "voice_prompt.google_voice", key, {});
  revalidatePath("/admin/phone/prompts");
  return { ok: true, message: "Back to the Google voice. Your recordings are kept below." };
}

export async function makeGoogleRecordingAction(key: string, wording: string): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts");
  try {
    const r = await makeGoogleRecording(key, wording, s.userId);
    if (!r) return { ok: false, message: "Not active yet: Google Text-to-Speech needs a Google Cloud billing account and key." };
    await log(s.userId, "voice_prompt.google_recording", key, { recordingId: r.id });
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  revalidatePath("/admin/phone/prompts");
  return { ok: true, message: "Google voice recording saved." };
}

export async function approvePromptAction(key: string): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts");
  const noWords = await (await import("@/lib/staff-perms")).actionRefusal(s, "action:approveWording"); // deep check A-01: the Approve Wording tick
  if (noWords) return { ok: false, message: noWords };
  if (!(key in PROMPTS)) return { ok: false, message: "Unknown prompt" };
  await approvePrompt(key, s.userId);
  await log(s.userId, "voice_prompt.approved", key, { wording: PROMPTS[key as PromptKey].text });
  revalidatePath("/admin/phone/prompts");
  return { ok: true, message: "Approved. This line plays on the phone now." };
}

/** Voice samples (listening only; never changes IVR_VOICE or a live line). */
export async function makeVoiceSamplesAction(): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts");
  const { makeVoiceSamples } = await import("@/lib/voice-samples");
  try {
    const made = await makeVoiceSamples(s.userId);
    if (made === null) return { ok: false, message: "Not active yet: Google Text-to-Speech needs a Google Cloud billing account and key (GOOGLE_TTS_API_KEY)." };
    await log(s.userId, "voice_samples.made", "voice-samples", { made });
    revalidatePath("/admin/phone/prompts");
    return { ok: true, message: made ? `Made ${made} voice sample${made > 1 ? "s" : ""}.` : "All samples are already made." };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/**
 * Recording alerts (Abraham, Nov 29, 2026, 3:40 PM): the Owner's choice for a line whose words a changed setting made
 * wrong, until its new recording is uploaded. A = new computer voice (default), B = split recordings. Owner only; logged.
 */
export async function recordingAlertChoiceAction(slot: string, choice: string): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts");
  if (choice !== "A" && choice !== "B") return { ok: false, message: "Pick one of the two options." };
  const { setFlagChoice } = await import("@/lib/recording-flags");
  if (!(await setFlagChoice(slot, choice, s.userId))) return { ok: false, message: "This recording no longer needs a change." };
  revalidatePath("/admin", "layout");
  return { ok: true, message: choice === "A" ? "Saved. Callers hear the new words in the computer voice until the new recording is uploaded." : "Saved. Callers hear the split recordings with the new number until the new recording is uploaded." };
}

/**
 * Rename a recording file (Abraham, Nov 21, 2026; new plan 3F item 5): the same audio under a new name. The file type
 * (.mp3 or .wav) is kept; nothing else changes and nothing is deleted. Owner only, logged.
 */
export async function renameRecordingAction(id: number, name: string): Promise<R> {
  const s = await requireOwner("/admin/phone/prompts");
  const rec = await getRecording(id);
  if (!rec) return { ok: false, message: "That recording was not found." };
  const ext = (rec.fileName.match(/\.(mp3|wav)$/i)?.[0] ?? "").toLowerCase();
  const base = name.trim().replace(/[\\/]+/g, " ").replace(/\.(mp3|wav)$/i, "").replace(/\s+/g, " ");
  if (!base || base.length > 150) return { ok: false, message: "Type a name under 150 letters." };
  const fileName = `${base}${ext}`;
  if (fileName === rec.fileName) return { ok: true, message: "Saved" };
  await db.update(schema.promptRecordings).set({ fileName }).where(eq(schema.promptRecordings.id, id));
  await log(s.userId, "voice_prompt.recording_renamed", rec.promptKey, { recordingId: id, from: rec.fileName, to: fileName });
  revalidatePath("/admin/phone/prompts");
  revalidatePath("/admin/phone/prompts/slots");
  return { ok: true, message: "Saved" };
}
