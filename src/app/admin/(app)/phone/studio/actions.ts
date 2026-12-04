"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import * as S from "@/lib/studio/store";
import { isDbId } from "@/lib/db-id";

/** Recording Studio (Abraham, Dec 4, 2026): every action is the Owner's and is refused while the switch is off. */
type R<T = object> = ({ ok: true } & T) | { ok: false; message: string };

async function gate() {
  const s = await requireOwner("/admin/phone/studio");
  if (!S.studioOn((await getSettings()) as unknown as Record<string, unknown>)) throw new Error(S.STUDIO_OFF);
  return s;
}
async function run<T extends object>(f: (userId: number | null) => Promise<T>): Promise<R<T>> {
  try {
    const s = await gate();
    return { ok: true, ...(await f(s.userId)) };
  } catch (e) {
    if ((e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) throw e;
    return { ok: false, message: (e as Error).message };
  }
}
const refresh = () => {
  revalidatePath("/admin/phone/studio");
  revalidatePath("/admin/phone/prompts/slots");
};

export async function startStudioFileAction(f: S.NewStudioFile) {
  return run(async (u) => ({ id: (await S.startStudioFile(f, u)).id }));
}

export async function studioChunkAction(form: FormData) {
  return run(async (u) => {
    const file = form.get("data") as Blob | null;
    if (!file) throw new Error("That piece of the file didn't arrive.");
    const fileId = Number(form.get("id"));
    if (!isDbId(fileId)) throw new Error("That recording is not on the list.");
    const r = await S.saveStudioChunk(fileId, Number(form.get("idx")), new Uint8Array(await file.arrayBuffer()), form.get("last") === "1", u);
    if (r.complete) refresh();
    return r;
  });
}

export async function saveToSlotAction(fileId: number, slotKey: string, notPuckOk: boolean) {
  if (!isDbId(fileId)) return { ok: false as const, message: "That recording is not on the list." };
  return run(async (u) => {
    const r = await S.saveToSlot(fileId, slotKey, u, { notPuckOk });
    refresh();
    return { ...r, message: "Saved on the line as Uploaded. Callers hear it only after you press Use This One." };
  });
}

export async function useThisOneAction(slotKey: string, recordingId: number) {
  return run(async (u) => {
    await S.useThisOne(slotKey, recordingId, u);
    refresh();
    revalidatePath("/admin/phone/prompts");
    return { message: "Callers hear this recording now." };
  });
}

export async function restoreVersionAction(id: number) {
  if (!isDbId(id)) return { ok: false as const, message: "That recording is not on the list." };
  return run(async (u) => {
    const r = await S.restoreVersion(id, u);
    refresh();
    return { id: r.id };
  });
}

export async function versionHistoryAction(id: number) {
  if (!isDbId(id)) return { ok: false as const, message: "That recording is not on the list." };
  return run(async () => ({
    versions: (await S.versionHistory(id)).map((v) => ({ id: v.id, name: v.name, note: v.note, createdBy: v.createdBy, createdAt: v.createdAt.toISOString(), deleted: Boolean(v.deletedAt), seconds: v.seconds })),
  }));
}

export async function deleteStudioFileAction(id: number, confirmations: number) {
  if (!isDbId(id)) return { ok: false as const, message: "That recording is not on the list." };
  return run(async (u) => {
    const r = await S.deleteStudioFile(id, u, confirmations);
    if ("deleted" in r) refresh();
    return r;
  });
}

export async function approveClipTextAction(id: number) {
  if (!isDbId(id)) return { ok: false as const, message: "That recording is not on the list." };
  return run(async (u) => {
    await S.approveClipText(id, u);
    refresh();
    return {};
  });
}

export async function saveProjectAction(name: string, data: unknown, id: number | null) {
  return run(async (u) => {
    const r = await S.saveProject(name, data, u, id);
    refresh();
    return { id: r.id };
  });
}

export async function getProjectAction(id: number) {
  if (!isDbId(id)) return { ok: false as const, message: "That recording is not on the list." };
  return run(async () => {
    const p = await S.getProject(id);
    if (!p) throw new Error("That project is not there.");
    return { project: { id: p.id, name: p.name, data: p.data as S.StudioProjectData } };
  });
}

/* ---------- Stage 4: Make from Text, one word, pronunciation test, call flow player ---------- */

export async function makeFromTextAction(o: { text: string; voice: string; speed: number; name?: string; overrideWarnings?: boolean }) {
  return run(async (u) => {
    const r = await (await import("@/lib/studio/tts")).makeClipFromText(o, u);
    if (!r.ok) throw new Error(r.message);
    refresh();
    return { id: r.id };
  });
}

/** One word in a voice and speed (word replace, and the pronunciation test button). Uses the paid Google voice. */
export async function makeWordAction(word: string, voice: string, speed: number) {
  return run(async () => {
    const r = await (await import("@/lib/studio/tts")).makeWord(word, voice, speed);
    if (!r.ok) throw new Error(r.message);
    return { wav: Array.from(r.wav) };
  });
}

export async function callFlowAction(screen: string, keys: string[]) {
  return run(async () => {
    const r = await (await import("@/lib/studio/call-flow")).callFlow(screen, keys);
    if (!r) throw new Error("That screen can't be played from the start.");
    return r;
  });
}

/* ---------- Stage 5: schedules, hall lists, approve by email, export ---------- */

/** Item 35: save the schedule rules. Each recording must be a finished upload made for that slot. */
export async function saveSchedulesAction(raw: unknown) {
  return run(async (u) => {
    const { cleanSchedules } = await import("@/lib/studio/schedule");
    const list = cleanSchedules(raw);
    const { getRecording, recordingKeysFor } = await import("@/lib/prompt-recordings");
    for (const s of list) {
      const r = await getRecording(s.recordingId);
      if (!r || !r.complete || r.source !== "upload" || !recordingKeysFor(s.slot).includes(r.promptKey)) throw new Error(`Recording ${s.recordingId} is not a finished upload for ${s.slot}.`);
    }
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("studioSchedules", JSON.stringify(list) as never, u, "Recording Studio: schedule");
    refresh();
    return { count: list.length };
  });
}

/** Item 17: save each hall's key number (new halls get the lowest free number). */
export async function saveHallKeysAction(raw: unknown) {
  return run(async (u) => {
    const { assignHallKeys, cleanHallKeys } = await import("@/lib/studio/hall-lists");
    const { hallEntries } = await import("@/lib/ivr/flow"); // the same halls the phone reads
    const st = (await getSettings()) as unknown as Record<string, unknown>;
    const keys = assignHallKeys(await hallEntries(st), cleanHallKeys(raw));
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("hallKeyNumbers", JSON.stringify(keys) as never, u, "Recording Studio: hall key numbers");
    refresh();
    return { keys };
  });
}

/** Item 17: mark a hall list as made now (it stops showing as needing a rebuild until the halls change). */
export async function markHallListBuiltAction(id: string, fingerprint: string) {
  return run(async (u) => {
    const { cleanBuilt } = await import("@/lib/studio/hall-lists");
    const st = (await getSettings()) as unknown as Record<string, unknown>;
    const built = cleanBuilt({ ...cleanBuilt(st.studioHallListsBuilt), [id]: fingerprint });
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("studioHallListsBuilt", JSON.stringify(built) as never, u, "Recording Studio: hall list made");
    refresh();
    return {};
  });
}

/** Item 38: email Abraham the clip's words with a Confirm link (switch studioEmailApproveOn, Off). */
export async function sendApprovalAction(fileId: number) {
  if (!isDbId(fileId)) return { ok: false as const, message: "That recording is not on the list." };
  return run(async (u) => {
    const { config } = await import("@/lib/config");
    const r = await (await import("@/lib/studio/email-approve")).sendApprovalEmail(fileId, config.baseUrl(), u);
    return { message: r.useLink ? "Sent, with the Use This One link." : "Sent. The words are confirmed only when the link is opened." };
  });
}

/** Item 33: what an export holds (the files and the projects); the browser fetches the files and makes the zip. */
export async function exportListAction(projectId: number | null) {
  if (projectId !== null && !isDbId(projectId)) return { ok: false as const, message: "That project is not on the list." };
  return run(async () => {
    const files = await S.listStudioFiles();
    const projects = projectId ? [await S.getProject(projectId)].filter((p): p is NonNullable<typeof p> => Boolean(p)) : await Promise.all((await S.listProjects()).map((p) => S.getProject(p.id)));
    const want = projectId ? new Set(projects.flatMap((p) => ((p!.data as S.StudioProjectData).tracks ?? []).flatMap((t) => t.clips.map((c) => c.fileId)))) : null;
    return {
      files: files.filter((f) => !want || want.has(f.id)).map((f) => ({ id: f.id, name: f.name, source: f.source, contentType: f.contentType, voice: f.voice, speedPercent: f.speedPercent, text: f.text, note: f.note, seconds: f.seconds })),
      projects: projects.filter(Boolean).map((p) => ({ name: p!.name, data: p!.data })),
    };
  });
}

/** The studio's own switches, on its page (Owner only; Record by Phone costs money, so it asks for the safety check). */
const STUDIO_SWITCH_KEYS = ["recordingStudio", "studioScheduleOn", "studioEmailApproveOn", "studioEmailUseButtonOn", "hallStableKeysOn", "studioPhoneRecordOn"] as const;
export async function studioSwitchAction(key: string, on: boolean, confirm?: { code: string; typed: string }): Promise<R> {
  try {
    const s = await requireOwner("/admin/phone/studio");
    if (s.role !== "owner") return { ok: false, message: "Only the Owner can change the Recording Studio switches." };
    if (!(STUDIO_SWITCH_KEYS as readonly string[]).includes(key)) return { ok: false, message: "That is not a Recording Studio switch." };
    const st = (await getSettings()) as unknown as Record<string, unknown>;
    if (key === "studioPhoneRecordOn") {
      const { sensitiveRefusal } = await import("@/lib/switch-guard");
      const form = new Map<string, string>([["switchCode", confirm?.code ?? ""], ["switchTyped", confirm?.typed ?? ""]]);
      const refusal = await sensitiveRefusal(s.userId ?? null, "studioPhoneRecordOn", on && st.studioPhoneRecordOn !== true, form);
      if (refusal) return { ok: false, message: `Not turned on. ${refusal}` };
    }
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting(key as never, on as never, s.userId, `Recording Studio switch ${on ? "on" : "off"}`);
    refresh();
    return { ok: true };
  } catch (e) {
    if ((e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) throw e;
    return { ok: false, message: (e as Error).message };
  }
}
