/**
 * New plan CF-2 (Website-First p2: main titles without decorative hyphens, slashes or dots; Dec 3, 2026): how the
 * website's built page titles join the page name and the business name. Abraham's question is open, so the default is
 * today's: "Name | Hup Up Attractions". Choices: "bar" (today), "comma" ("Name, Hup Up Attractions"), "name" (the page
 * name only). No new words: only the joining mark changes. Titles the Owner types himself (Admin > Website, SEO) are
 * never changed by this.
 */
export const TITLE_STYLES = ["bar", "comma", "name"] as const;
export type TitleStyle = (typeof TITLE_STYLES)[number];
export const BUSINESS = "Hup Up Attractions";

export function titleStyle(s: Record<string, unknown>): TitleStyle {
  const v = String(s.siteTitleStyle ?? "bar");
  return (TITLE_STYLES as readonly string[]).includes(v) ? (v as TitleStyle) : "bar";
}

export function brandTitle(name: string, s: Record<string, unknown>): string {
  // a title that already names the business (typed by the Owner) is used as it is, never "... | Hup Up Attractions | Hup Up Attractions"
  if (name.toLowerCase().includes(BUSINESS.toLowerCase())) return name;
  switch (titleStyle(s)) {
    case "comma":
      return `${name}, ${BUSINESS}`;
    case "name":
      return name;
    default:
      return `${name} | ${BUSINESS}`;
  }
}
