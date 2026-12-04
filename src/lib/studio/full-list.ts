import { db, schema } from "@/lib/db";
import { todayISO } from "@/lib/dates";

/**
 * The Full Recording List (Recording Studio item 18): every slot with its words, the file that plays, any upload
 * waiting, the voice, speed, length, date and status; search and filters; CSV for Google Sheets.
 *   Live: a recording plays on the line.
 *   Waiting: an uploaded file is there but none plays yet (Use This One not pressed).
 *   TTS Only: only a Google voice clip made from text, no uploaded file.
 *   Not Recorded: no file at all (the phone line speaks it with the live Google voice).
 */
export type ListStatus = "live" | "waiting" | "tts" | "none";
export const LIST_STATUS_LABEL: Record<ListStatus, string> = { live: "Live", waiting: "Waiting", tts: "TTS Only", none: "Not Recorded" };

export type FullListRow = {
  key: string;
  kind: string;
  group: string;
  label: string;
  text: string;
  status: ListStatus;
  confirmed: boolean;
  liveId: number | null;
  liveFile: string | null;
  liveDate: Date | null;
  waiting: { id: number; fileName: string; createdAt: Date }[];
  voice: string;
  speed: number | null;
  seconds: number | null;
};

export function rowStatus(playing: boolean, uploads: number, google: number): ListStatus {
  if (playing) return "live";
  if (uploads) return "waiting";
  if (google) return "tts";
  return "none";
}

/** Length in seconds of a plain WAV from its size and header numbers (null when unknown). */
export const wavSecondsFromSize = (sizeBytes: number, rate: number, channels = 1, bits = 16) => (rate > 0 ? Math.max(0, sizeBytes - 44) / (rate * channels * (bits / 8)) : null);

export async function fullRecordingList(): Promise<FullListRow[]> {
  const { slotsWithStatus } = await import("@/lib/slot-status");
  const slots = await slotsWithStatus();
  const recs = await db
    .select({ id: schema.promptRecordings.id, key: schema.promptRecordings.promptKey, source: schema.promptRecordings.source, fileName: schema.promptRecordings.fileName, complete: schema.promptRecordings.complete, createdAt: schema.promptRecordings.createdAt })
    .from(schema.promptRecordings);
  const byKey = new Map<string, typeof recs>();
  for (const r of recs) if (r.complete) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r]);
  const recById = new Map(recs.map((r) => [r.id, r]));
  // speed, voice and length are known for files saved from the studio
  const saves = await db.select().from(schema.studioSlotSaves);
  const files = new Map((await db.select().from(schema.studioFiles)).map((f) => [f.id, f]));
  const studioByRec = new Map(saves.map((s) => [s.recordingId, files.get(s.fileId)]));
  const { parseSlotVoices, PUCK_VOICE } = await import("@/lib/slot-voices");
  const { getSettings } = await import("@/lib/settings");
  const voices = parseSlotVoices(((await getSettings()) as unknown as Record<string, unknown>).slotVoices);
  return slots.map((s) => {
    const mine = byKey.get(s.key) ?? [];
    const uploads = mine.filter((r) => r.source === "upload");
    const google = mine.filter((r) => r.source === "google");
    const live = s.liveRecordingId ? recById.get(s.liveRecordingId) ?? null : null;
    const studio = live ? studioByRec.get(live.id) : undefined;
    const waiting = uploads.filter((u) => u.id !== s.liveRecordingId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const voice = studio?.voice ?? (live ? (live.source === "google" ? PUCK_VOICE : "Uploaded File") : voices[s.key] === "achird" ? "Achird" : "Puck (Live Google Voice)");
    return {
      key: s.key,
      kind: s.kind,
      group: s.group,
      label: s.label,
      text: s.text,
      status: rowStatus(s.playing, uploads.length, google.length),
      confirmed: s.status !== "waiting",
      liveId: live?.id ?? null,
      liveFile: live?.fileName ?? null,
      liveDate: live?.createdAt ?? null,
      waiting: waiting.map((w) => ({ id: w.id, fileName: w.fileName, createdAt: w.createdAt })),
      voice: voice.replace(/^Google\.en-US-Chirp3-HD-/, ""),
      speed: studio?.speedPercent ?? null,
      seconds: studio?.seconds ?? null,
    };
  });
}

export type ListFilter = { q?: string; status?: string; kind?: string; group?: string };

export function filterList(rows: FullListRow[], f: ListFilter): FullListRow[] {
  const q = (f.q ?? "").trim().toLowerCase();
  return rows.filter(
    (r) =>
      (!q || r.key.toLowerCase().includes(q) || r.label.toLowerCase().includes(q) || r.text.toLowerCase().includes(q) || (r.liveFile ?? "").toLowerCase().includes(q)) &&
      (!f.status || r.status === f.status) &&
      (!f.kind || r.kind === f.kind) &&
      (!f.group || r.group === f.group),
  );
}

export const LIST_CSV_HEADER = ["Slot", "Kind", "Group", "Name", "Text", "Status", "Live File", "Waiting Uploads", "Voice", "Speed", "Length (Seconds)", "Date"];

export function listCsvRows(rows: FullListRow[]): string[][] {
  return rows.map((r) => [
    r.key,
    r.kind,
    r.group,
    r.label,
    r.text,
    LIST_STATUS_LABEL[r.status],
    r.liveFile ?? "",
    r.waiting.map((w) => w.fileName).join("; "),
    r.voice,
    r.speed != null ? `${r.speed}%` : "",
    r.seconds != null ? String(r.seconds) : "",
    r.liveDate ? todayISO(r.liveDate) : "",
  ]);
}
