"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import * as S from "@/lib/studio/store";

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
    const r = await S.saveStudioChunk(Number(form.get("id")), Number(form.get("idx")), new Uint8Array(await file.arrayBuffer()), form.get("last") === "1", u);
    if (r.complete) refresh();
    return r;
  });
}

export async function saveToSlotAction(fileId: number, slotKey: string, notPuckOk: boolean) {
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
  return run(async (u) => {
    const r = await S.restoreVersion(id, u);
    refresh();
    return { id: r.id };
  });
}

export async function versionHistoryAction(id: number) {
  return run(async () => ({
    versions: (await S.versionHistory(id)).map((v) => ({ id: v.id, name: v.name, note: v.note, createdBy: v.createdBy, createdAt: v.createdAt.toISOString(), deleted: Boolean(v.deletedAt), seconds: v.seconds })),
  }));
}

export async function deleteStudioFileAction(id: number, confirmations: number) {
  return run(async (u) => {
    const r = await S.deleteStudioFile(id, u, confirmations);
    if ("deleted" in r) refresh();
    return r;
  });
}

export async function approveClipTextAction(id: number) {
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
