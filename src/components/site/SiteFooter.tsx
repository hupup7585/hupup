import type { SiteContent } from "@/lib/site-content";
import { termsActive } from "@/lib/rental-terms";
import SiteFooterView from "./SiteFooterView";

/** New plan CF-3 (switch siteFooterHoursAreaOn, Off): the hours and towns, in the words of their own sections. */
export function footerExtra(c: Pick<SiteContent, "footerHoursAreaOn" | "officeHours" | "serviceArea" | "hoursShown">): { hours: string[]; towns: string[] } | undefined {
  if (!c.footerHoursAreaOn) return undefined;
  // the towns as the Service Area section shows them (already without the hidden town)
  const towns = [c.serviceArea.main, ...c.serviceArea.also].filter(Boolean);
  return { hours: c.hoursShown ?? c.officeHours.lines, towns }; // the same list as Our Hours on the home page (hidden lines left out)
}

export default function SiteFooter({ c }: { c: SiteContent }) {
  return <SiteFooterView c={c} termsLink={c.termsLive ?? termsActive()} headings={{ explore: c.words.labels.footerExplore, rentals: c.words.labels.footerRentals, contact: c.words.labels.footerContact }} blurb={c.words.footerBlurb} nav={c.words.nav} rentalsLinks={c.rentalsOn ?? true} extra={footerExtra(c)} />;
}
