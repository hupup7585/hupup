/**
 * Coverage A238 (Complete Rental System, Appendix A p31: wholesale or private items hidden from the website), built
 * as an Admin list (Abraham, Dec 3, 2026, 2:52 PM). Empty by default ("siteHiddenItems"): every active item shows,
 * as today. An item named here (one per line, as in the catalog, any capitals) stays in the catalog, on the phone and
 * bookable by staff, but is left off every website page, the sitemap and the app and partner addresses.
 */
export function hiddenItemNames(s: Record<string, unknown>): Set<string> {
  return new Set(String(s.siteHiddenItems ?? "").replace(/\r/g, "").split("\n").map((x) => x.trim().toLowerCase()).filter(Boolean));
}
export const shownOnWebsite = (s: Record<string, unknown>, name: string) => !hiddenItemNames(s).has(name.trim().toLowerCase());

export function checkHiddenItems(text: string): string | null {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (lines.some((l) => /[<>|]/.test(l))) return "Write the item names only, one per line.";
  if (lines.some((l) => l.trim().length > 120)) return "Keep each name to 120 characters.";
  return lines.length > 300 ? "Up to 300 items." : null;
}
