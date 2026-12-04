/* Admin idea #2: the parts of the Owner daily summary (browser-safe). */
export const SUMMARY_SECTIONS = ["orders", "money", "calls", "problems"] as const;
export type SummarySection = (typeof SUMMARY_SECTIONS)[number];
export const SECTION_LABEL: Record<SummarySection, string> = { orders: "Orders", money: "Money", calls: "Calls", problems: "Problems" };

export function parseSections(raw: unknown): SummarySection[] {
  const words = String(raw ?? "").toLowerCase().split(/[\s,]+/).filter(Boolean);
  const out = SUMMARY_SECTIONS.filter((s) => words.includes(s));
  return words.length ? out : [...SUMMARY_SECTIONS];
}
export function sectionsRule(v: string): string | null {
  const bad = v.toLowerCase().split(/[\s,]+/).filter(Boolean).filter((w) => !(SUMMARY_SECTIONS as readonly string[]).includes(w));
  return bad.length ? `Use only: ${SUMMARY_SECTIONS.join(", ")} (not "${bad[0]}").` : null;
}

