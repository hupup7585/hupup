import type { SiteContent } from "@/lib/site-content";
import { termsActive } from "@/lib/rental-terms";
import SiteFooterView from "./SiteFooterView";
import { titleCase } from "@/lib/title-case";

/** New plan CF-3 (switch siteFooterHoursAreaOn, Off): the hours and towns, in the words of their own sections. */
export function footerExtra(c: Pick<SiteContent, "footerHoursAreaOn" | "officeHours" | "serviceArea" | "hoursShown">): { hours: string[]; towns: string[] } | undefined {
  if (!c.footerHoursAreaOn) return undefined;
  // the towns as the Service Area section shows them (already without the hidden town)
  const towns = [c.serviceArea.main, ...c.serviceArea.also].filter(Boolean);
  // the same customer service rows as Our Hours on the home page (hidden lines left out). Never a different list: when
  // they cannot be read, the footer shows no hours rather than the old office list.
  return { hours: c.hoursShown ?? [], towns };
}

/** New plan (switch siteContactButtonOn, Off): the corner "Text us / Call us" button; it opens the phone's own text or call screen. */
export function ContactButton({ words, phoneE164 }: { words: { text: string; call: string }; phoneE164: string }) {
  return (
    <div className="fixed bottom-4 right-4 z-40 flex gap-2" data-contact-button>
      <a href={`sms:${phoneE164}`} className="rounded-full border-2 border-hu-deep bg-hu-yellow px-4 py-2 font-bold text-hu-deep shadow-lg">{titleCase(words.text)}</a>
      <a href={`tel:${phoneE164}`} className="rounded-full bg-hu-deep px-4 py-2 font-bold text-white shadow-lg">{titleCase(words.call)}</a>
    </div>
  );
}

export default function SiteFooter({ c }: { c: SiteContent }) {
  return (
    <>
      <SiteFooterView c={c} termsLink={c.termsLive ?? termsActive()} headings={{ explore: c.words.labels.footerExplore, rentals: c.words.labels.footerRentals, contact: c.words.labels.footerContact }} blurb={c.words.footerBlurb} nav={c.words.nav} rentalsLinks={c.rentalsOn ?? true} extra={footerExtra(c)} />
      {c.contactButton && <ContactButton words={c.contactButton} phoneE164={c.phoneE164} />}
    </>
  );
}
