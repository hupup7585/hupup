/**
 * New plan P1-14 (Website-First p5 J; Dec 3, 2026): an accessibility statement page (/accessibility). Off by default.
 * The words are a DRAFT until the Owner saves his own (siteA11yStatement): the preview site shows the draft, the live
 * site shows the page only with his words. The phone number is added by the page, never typed into the words.
 */
export const DRAFT_A11Y_STATEMENT = {
  heading: "Accessibility",
  text: "We want everyone to be able to use our website. If anything on this site is hard to read or use, please call us and we will gladly help you by phone and share the information you need.",
};

export function checkA11yStatement(v: string): string | null {
  const t = String(v ?? "").trim();
  if (!t) return null;
  if (/[<>]/.test(t)) return "Plain words only: no < or > signs.";
  if (/\bmiddletown\b/i.test(t)) return "Middletown is served but never shown on the website: please leave it out.";
  if (t.length > 3000) return "Keep it under 3,000 characters.";
  return null;
}

export function a11yStatementPage(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): { heading: string; paragraphs: string[]; approved: boolean } | null {
  if (!(s.siteA11yStatementOn === true || s.siteA11yStatementOn === "on" || s.siteA11yStatementOn === "true")) return null;
  const own = String(s.siteA11yStatement ?? "").trim();
  if (!own && env.VERCEL_ENV === "production") return null;
  const text = own || DRAFT_A11Y_STATEMENT.text;
  return { heading: DRAFT_A11Y_STATEMENT.heading, paragraphs: text.replace(/\r/g, "").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean), approved: Boolean(own) };
}
