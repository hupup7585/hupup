/**
 * New plan 9C (Abraham, Dec 2, 2026): a phone menu that is one line saying each choice and its key (the email endings,
 * the zip towns) follows an Owner's list only once the words that line plays say exactly that list. True when the words
 * say each phrase in order, then the last phrase, and no key past the last one.
 */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
export function menuSaysInOrder(words: string, phrases: string[], last: string, lastKey: number): boolean {
  const w = norm(words);
  let at = 0;
  for (const p of phrases) {
    const k = w.indexOf(norm(p), at);
    if (k < 0) return false;
    at = k + 1;
  }
  return w.includes(norm(last)) && !w.includes(norm(`press ${lastKey + 1}`));
}
/** The words a one-line menu plays: its recording's words, or the Admin wording with no recording. A recording whose
    words are not known gives null (today's keys stay). */
export function heardWords(o: { recordingId?: number | null; audioUrl?: string | null; recordedWords?: string | null } | undefined, text: string): string | null {
  if (o?.recordingId || o?.audioUrl) return o.recordedWords?.trim() || null;
  return text;
}

/**
 * PH-20: the keys a read-back line names for continue / start over / add more ("To continue, press pound." "If that is
 * correct, press 1." "To try again, press 2." "To add more, press 3."). Each key at most once; null when a job has no
 * key or two jobs share one (then today's keys stay).
 */
export function readbackKeys(words: string): { cont: string; restart: string; add: string | null } | null {
  const out: { cont?: string; restart?: string; add?: string } = {};
  for (const clause of words.split(/(?<=\.)\s+/)) {
    const m = clause.toLowerCase().match(/press (pound|star|\d)\b/);
    if (!m) continue;
    const key = m[1] === "pound" ? "#" : m[1] === "star" ? "*" : m[1];
    const c = clause.toLowerCase();
    const job = /add more/.test(c) ? "add" : /start over|try again/.test(c) ? "restart" : /continue|correct/.test(c) ? "cont" : null;
    if (!job || out[job]) return null;
    out[job] = key;
  }
  if (!out.cont || !out.restart) return null;
  const keys = [out.cont, out.restart, out.add].filter(Boolean);
  if (new Set(keys).size !== keys.length || keys.includes("*")) return null;
  return { cont: out.cont, restart: out.restart, add: out.add ?? null };
}
