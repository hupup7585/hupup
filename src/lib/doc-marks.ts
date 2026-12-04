/**
 * New plan A405 (Dec 3, 2026): bold or highlight key terms in document templates (Documents to Sign) and in the Owner's
 * published Terms text. A simple mark in the words: **words** for bold, ==words== for highlight. Switch docMarksOn
 * (Off = the marks are not read and the text shows exactly as today). The text never becomes HTML: it is split into
 * plain pieces that the page shows with React (which escapes them), and the printable bundle escapes first.
 */
type St = Record<string, unknown> | null | undefined;
export const docMarksOn = (st: St) => st?.docMarksOn === true;

export type MarkPart = { text: string; bold?: true; mark?: true };
const MARK = /\*\*([^*\n]+?)\*\*|==([^=\n]+?)==/g;

/** "Pay **in full** by ==Friday==" -> plain, bold and highlight pieces. Unclosed marks stay as typed. */
export function parseMarks(text: string): MarkPart[] {
  const out: MarkPart[] = [];
  let last = 0;
  for (const m of text.matchAll(MARK)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ text: text.slice(last, at) });
    out.push(m[1] !== undefined ? { text: m[1], bold: true } : { text: m[2], mark: true });
    last = at + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** For the printable bundle (HTML): every piece escaped, only <b> and <mark> added by us. */
export function marksToHtml(text: string, on: boolean): string {
  if (!on) return esc(text);
  return parseMarks(text).map((p) => (p.bold ? `<b>${esc(p.text)}</b>` : p.mark ? `<mark>${esc(p.text)}</mark>` : esc(p.text))).join("");
}
