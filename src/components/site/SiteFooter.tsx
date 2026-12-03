import type { SiteContent } from "@/lib/site-content";
import { termsActive } from "@/lib/rental-terms";
import SiteFooterView from "./SiteFooterView";

export default function SiteFooter({ c }: { c: SiteContent }) {
  return <SiteFooterView c={c} termsLink={c.termsLive ?? termsActive()} headings={{ explore: c.words.labels.footerExplore, rentals: c.words.labels.footerRentals, contact: c.words.labels.footerContact }} blurb={c.words.footerBlurb} nav={c.words.nav} rentalsLinks={c.rentalsOn ?? true} />;
}
