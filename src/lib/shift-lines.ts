/** A47: the pure parts of the shift reminder list (no database), shared by the job and the Admin check. */
import { toE164 } from "@/lib/phone";

export type ShiftLine = { name: string; phone: string; start: number };

/** Minutes after midnight for "8:00", "8:00 AM", "2:30 pm", "14:30"; null when not a time. */
export function parseStart(v: string): number | null {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*([ap]\.?m\.?)?$/i.exec(v.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    const pm = /^p/i.test(m[3]);
    h = (h % 12) + (pm ? 12 : 0);
  } else if (h > 23) return null;
  return h * 60 + min;
}

export function parseShiftLines(raw: unknown): { lines: ShiftLine[]; problems: string[] } {
  const lines: ShiftLine[] = [];
  const problems: string[] = [];
  for (const l of String(raw ?? "").split("\n").map((x) => x.trim()).filter(Boolean)) {
    const [name = "", phone = "", start = ""] = l.split("|").map((x) => x.trim());
    const p = toE164(phone);
    const s = parseStart(start);
    if (!name || !p || s === null) problems.push(`"${l}": write it as Name | phone | start time, like Yossi | 845-555-0101 | 8:00 AM.`);
    else lines.push({ name, phone: p, start: s });
  }
  return { lines, problems };
}

/** The Admin field's check: null when every line is complete. */
export function checkShiftLines(v: string): string | null {
  const { problems } = parseShiftLines(v);
  return problems.length ? problems[0] : null;
}
