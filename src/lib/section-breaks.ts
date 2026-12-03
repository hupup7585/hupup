/**
 * WB-37 (deep check website, Dec 2, 2026): a section break with the logo between home page sections.
 * siteSectionBreaks: empty (today: none), or the spots, comma separated, 1 to 9. Spot n is right after the n-th section
 * shown on the page (Stay Informed, always last, is not counted). With today's order: 1 = after the top, 2 = between
 * Our Rentals and Why Choose Hup Up Attractions (the suggested spot), 3 = after Why Choose, and so on.
 */
export const SECTION_BREAK_MAX = 9;

/** The chosen spots, or an error. */
export function parseSectionBreaks(raw: unknown): { spots: number[]; error: string | null } {
  const text = String(raw ?? "").trim();
  if (!text) return { spots: [], error: null };
  const parts = text.split(/[\s,]+/).filter(Boolean);
  const spots: number[] = [];
  for (const p of parts) {
    const n = Number(p);
    if (!Number.isInteger(n) || n < 1 || n > SECTION_BREAK_MAX) return { spots: [], error: `Use spot numbers 1 to ${SECTION_BREAK_MAX}, separated by commas (for example: 2 or 2, 5).` };
    if (!spots.includes(n)) spots.push(n);
  }
  return { spots: spots.sort((a, b) => a - b), error: null };
}

export const checkSectionBreaks = (raw: unknown): string | null => parseSectionBreaks(raw).error;

/** Is there a break right after the section at this index (0-based) of the shown sections? Never after the last one. */
export function breakAfter(spots: number[], index: number, shown: number): boolean {
  return index < shown - 1 && spots.includes(index + 1);
}
