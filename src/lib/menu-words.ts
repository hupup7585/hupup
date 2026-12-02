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
