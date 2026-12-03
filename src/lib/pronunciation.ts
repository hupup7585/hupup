/**
 * Item 73 (new plan, Abraham, Dec 2, 2026): the pronunciation list for the live voice: a word as written and how the
 * voice says it (Hotline prompts > Pronunciation). To start it holds today's two (Chanukah said "Hanukkah", Chol Hamoed
 * said "Hola moed"), so nothing changes (R5). Dates ("Sunday, November twenty-second"), Saturday said "Shabbes" and
 * "1 dollar" are recordings and stay as they are. The phone reads this list once Claude connects it
 * (PRONUNCIATION_CONNECTED; today the phone uses spokenSpelling in src/lib/ivr/flow.ts with the same two words).
 * Deep check A-25 (Dec 3, 2026): connected. Each call reads the list; with nothing saved it is today's two words.
 */
export type Pronunciation = { written: string; spoken: string; on: boolean };
export const PRONUNCIATION_CONNECTED = true;
export const DEFAULT_PRONUNCIATIONS: Pronunciation[] = [
  { written: "Chanukah", spoken: "Hanukkah", on: true },
  { written: "Chol Hamoed", spoken: "Hola moed", on: true },
];

const clean = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 60);

/** The saved list, or today's two when nothing is saved. */
export function pronunciationList(st: Record<string, unknown> | null | undefined): Pronunciation[] {
  const raw = st?.pronunciations;
  let v: unknown = raw;
  if (typeof v === "string") {
    try {
      v = v.trim() ? JSON.parse(v) : null;
    } catch {
      v = null;
    }
  }
  if (!Array.isArray(v)) return DEFAULT_PRONUNCIATIONS.map((p) => ({ ...p }));
  return cleanPronunciations(v as Pronunciation[]).list;
}

/** Check a list from Admin: both boxes filled, no word twice, at most 100. */
export function cleanPronunciations(list: Pronunciation[]): { list: Pronunciation[]; error?: string } {
  const out: Pronunciation[] = [];
  const seen = new Set<string>();
  for (const p of list ?? []) {
    const written = clean(p?.written);
    const spoken = clean(p?.spoken);
    if (!written && !spoken) continue;
    if (!written || !spoken) return { list: out, error: "Each line needs the word as written and how the voice says it." };
    if (seen.has(written.toLowerCase())) return { list: out, error: `"${written}" is in the list twice.` };
    seen.add(written.toLowerCase());
    out.push({ written, spoken, on: p?.on !== false });
  }
  if (out.length > 100) return { list: out.slice(0, 100), error: "At most 100 words." };
  return { list: out };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The text as the voice should say it: each word that is on, whole words only, capitals ignored, longest first, in one
 *  pass (a word already changed is never changed again, and the spoken text is used exactly as typed). */
export function applyPronunciation(text: string, list: Pronunciation[]): string {
  const on = [...list].filter((x) => x.on && x.written).sort((a, b) => b.written.length - a.written.length);
  if (!on.length) return text;
  const say = new Map(on.map((p) => [p.written.toLowerCase(), p.spoken]));
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${on.map((p) => esc(p.written)).join("|")})(?![\\p{L}\\p{N}])`, "giu");
  return text.replace(re, (m) => say.get(m.toLowerCase()) ?? m);
}

/** Deep check A-25: the voice's spelling of a line: every word on the list that is on, as the voice says it (exact
 *  case, every time it appears, in list order), the same way the phone did with its two fixed words. */
export function applyPronunciations(text: string, list: Pronunciation[]): string {
  let out = text;
  for (const p of list) if (p.on && p.written) out = out.split(p.written).join(p.spoken);
  return out;
}
