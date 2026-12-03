/**
 * Deep check W-06 (Dec 2, 2026): blocks on the Owner's pages, typed in the same plain-text box (Website: pages). A
 * paragraph (text between blank lines) becomes a block by how it starts; anything else stays a plain paragraph, so
 * pages written before show exactly as before ("new blocks only appear when used").
 *   ## A heading                         -> a heading (the page title stays the only H1)
 *   - one line per point                 -> a bullet list (every line starts with "- ")
 *   [Button: Label | call]               -> a button: call, text, /p/name, /#section or https://...
 *   [Picture: https://... | alt text]    -> a picture; the words for people who cannot see it are required
 *   Q: question / A: answer (two lines)  -> a FAQ entry (with Google's FAQ data on the page)
 *   [Items: Category name]               -> the catalog items of that category, with photo and price
 */
export type PageBlock =
  | { kind: "p"; text: string }
  | { kind: "h2"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "button"; label: string; target: string }
  | { kind: "picture"; src: string; alt: string }
  | { kind: "faq"; q: string; a: string }
  | { kind: "items"; category: string };

const BUTTON = /^\[Button:\s*([^|\]]+?)\s*\|\s*([^\]]+?)\s*\]$/i;
const PICTURE = /^\[Picture:\s*([^|\]]+?)\s*\|\s*([^\]]*?)\s*\]$/i;
const ITEMS = /^\[Items:\s*([^\]]+?)\s*\]$/i;
const FAQ = /^Q:\s*([\s\S]+?)\n\s*A:\s*([\s\S]+)$/;

export function goodButtonTarget(t: string): boolean {
  return /^(call|text)$/i.test(t) || /^\/p\/[a-z0-9]+(-[a-z0-9]+)*$/.test(t) || /^\/#[a-z0-9-]+$/.test(t) || /^https:\/\/[^\s"']+$/.test(t);
}

/** One paragraph (raw, with its lines) as a block, or an error in plain words. */
export function parseBlock(raw: string): PageBlock | { error: string } {
  const t = raw.trim();
  if (t.startsWith("## ")) {
    const text = t.slice(3).replace(/\s*\n\s*/g, " ").trim();
    return text ? { kind: "h2", text } : { error: "A heading (## ) needs its words." };
  }
  if (/^\[Button:/i.test(t)) {
    const m = BUTTON.exec(t);
    if (!m) return { error: `"${t}": write [Button: Label | call] (call, text, /p/name, /#section or https://...).` };
    if (!goodButtonTarget(m[2])) return { error: `"${m[1]}": the button goes to call, text, /p/name, /#section or an https:// address.` };
    return { kind: "button", label: m[1], target: m[2] };
  }
  if (/^\[Picture:/i.test(t)) {
    const m = PICTURE.exec(t);
    if (!m || !/^https:\/\/[^\s"']+$/.test(m[1])) return { error: `"${t}": write [Picture: https://... | what the picture shows].` };
    if (m[2].trim().length < 3) return { error: "Every picture needs a few words saying what it shows (for people who cannot see it, and for Google)." };
    return { kind: "picture", src: m[1], alt: m[2].trim() };
  }
  if (/^\[Items:/i.test(t)) {
    const m = ITEMS.exec(t);
    return m ? { kind: "items", category: m[1] } : { error: `"${t}": write [Items: Category name].` };
  }
  if (/^Q:/.test(t)) {
    const m = FAQ.exec(t);
    if (!m) return { error: `"${t.slice(0, 40)}": a question (Q:) needs its answer on the next line (A:).` };
    return { kind: "faq", q: m[1].replace(/\s*\n\s*/g, " ").trim(), a: m[2].replace(/\s*\n\s*/g, " ").trim() };
  }
  const lines = t.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length && lines.every((l) => l.startsWith("- "))) return { kind: "list", items: lines.map((l) => l.slice(2).trim()).filter(Boolean) };
  return { kind: "p", text: t.replace(/\s*\n\s*/g, " ") };
}

export function pageBlocks(text: string): PageBlock[] {
  return text
    .replace(/\r/g, "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(parseBlock)
    .filter((b): b is PageBlock => !("error" in b));
}

/** The first error on a page's text (null = fine). */
export function checkPageBlocks(text: string): string | null {
  for (const p of text.replace(/\r/g, "").split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)) {
    const b = parseBlock(p);
    if ("error" in b) return b.error;
  }
  return null;
}

/** Google's FAQ data for the page's questions (null when there are none). */
export function faqJsonLd(blocks: PageBlock[]): Record<string, unknown> | null {
  const qs = blocks.filter((b): b is Extract<PageBlock, { kind: "faq" }> => b.kind === "faq");
  if (!qs.length) return null;
  return { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: qs.map((q) => ({ "@type": "Question", name: q.q, acceptedAnswer: { "@type": "Answer", text: q.a } })) };
}
