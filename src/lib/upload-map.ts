/**
 * Many recordings at once (new plan 3F item 7, Dec 2, 2026): which slot each uploaded file goes into. A CSV picked with
 * the files ("file name, slot" per row; the slot by its key or its name) decides first; any other file goes to the
 * slot whose name, text or lookup key matches its file name, as before. Uploading never presses Use this one.
 */
export type UploadSlot = { key: string; label: string; text: string; lookup?: string | null };

const norm = (s: string) => s.toLowerCase().replace(/\.[a-z0-9]+$/, "").replace(/[^a-z0-9]+/g, "");

/** "file, slot" rows from a CSV (a header row with "file" in it is skipped); quotes around a value are allowed. */
export function parseUploadCsv(csv: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const raw of csv.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const cells = (line.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? []).map((c) => c.replace(/,$/, "").trim().replace(/^"|"$/g, "").replace(/""/g, '"'));
    const [file, slot] = cells;
    if (!file || !slot || /^file/i.test(file)) continue;
    out.set(file.toLowerCase(), slot);
  }
  return out;
}

/** The slot for one file: the CSV row first (by key or name), else the file-name match; null = no slot. */
export function slotForFile(fileName: string, slots: readonly UploadSlot[], csv?: Map<string, string>): UploadSlot | null {
  const wanted = csv?.get(fileName.toLowerCase());
  if (wanted) return slots.find((s) => s.key === wanted) ?? slots.find((s) => norm(s.label) === norm(wanted)) ?? null;
  const n = norm(fileName);
  return slots.find((s) => [s.label, s.label.replace(/^[^-]+ - /, ""), s.text, s.lookup ?? "", s.key.replace(/^[a-z]+:/, "")].some((x) => x && norm(x) === n)) ?? null;
}
