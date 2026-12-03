import type { SiteContent } from "@/lib/site-content";
import { BUSINESS_NAME_NB } from "@/lib/site-copy";
import { NAV } from "./SiteHeader";
import { Mail, Phone } from "lucide-react";
import { SITE_WORD_DEFAULTS } from "@/lib/site-words";
import { titleCase } from "@/lib/title-case";
import { ICON_STROKE, Wordmark } from "./parts";

/** The year in New York now (deep check 0600 M36): UTC turned the year about 5 hours early on Dec 31. */
export function footerYear(at: Date = new Date()): number {
  return Number(at.toLocaleString("en-US", { timeZone: "America/New_York", year: "numeric" }));
}

/** The footer itself, with no server-only imports, so the error page can show it even when the database is down. */
/** Website Phase W9 (Nov 30, 2026): the three column headings from Admin; the error page (no database) shows the starting words. */
const FOOTER_HEADINGS_DEFAULT = { explore: SITE_WORD_DEFAULTS.siteFooterExplore, rentals: SITE_WORD_DEFAULTS.siteFooterRentals, contact: SITE_WORD_DEFAULTS.siteFooterContact };

/** The footer's short description, today's words (website plan item 66: editable in Admin, Footer: short description). */
export const FOOTER_BLURB_DEFAULT = "Jumping balloons, laser tag, inflatable mazes, and paddle boats for parties, schools, celebrations, and special occasions. Reservations by phone.";

export default function SiteFooterView({ c, termsLink, headings = FOOTER_HEADINGS_DEFAULT, blurb = FOOTER_BLURB_DEFAULT, nav = NAV, rentalsLinks = true, extra }: { c: Pick<SiteContent, "logoUrl" | "categories" | "phoneDisplay" | "phoneE164" | "email"> & Partial<Pick<SiteContent, "logoLook">>; termsLink: boolean; headings?: { explore: string; rentals: string; contact: string }; blurb?: string; nav?: readonly (readonly [string, string])[]; rentalsLinks?: boolean; extra?: { hours: string[]; towns: string[] } }) {
  const year = footerYear(); // deep check 0600 M36: the New York year (UTC showed next year on Dec 31 evening)
  return (
    <footer className="bg-hu-deep text-white">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1.2fr]">
        <div>
          <Wordmark logoUrl={c.logoUrl} light sky={Boolean(c.logoLook?.footer)} />
          <p className="mt-4 max-w-xs leading-relaxed text-white/85">
            {blurb}
          </p>
        </div>
        <div>
          <h2 className="mb-3 font-display text-lg font-bold">{titleCase(headings.explore)}</h2>
          <ul className="space-y-2 text-white/85">
            {nav.map(([label, href], i) => (
              <li key={`${i}-${href}`}>
                <a href={href} className="hover:text-hu-yellow">
                  {titleCase(label)}
                </a>
              </li>
            ))}
          </ul>
        </div>
        {rentalsLinks && (
        <div>
          <h2 className="mb-3 font-display text-lg font-bold">{titleCase(headings.rentals)}</h2>
          <ul className="space-y-2 text-white/85">
            {c.categories.map((cat) => (
              <li key={cat.id}>
                <a href={`/#${cat.slug}`} className="hover:text-hu-yellow">
                  {cat.name}
                </a>
              </li>
            ))}
          </ul>
        </div>
        )}
        <div>
          <h2 className="mb-3 font-display text-lg font-bold">{titleCase(headings.contact)}</h2>
          <a href={`tel:${c.phoneE164}`} className="flex items-center gap-2 text-xl font-bold text-hu-yellow">
            <Phone className="h-5 w-5" strokeWidth={ICON_STROKE} aria-hidden /> {c.phoneDisplay}
          </a>
          <a href={`mailto:${c.email}`} className="mt-2 flex items-center gap-2 break-all text-white/85 hover:text-hu-yellow">
            <Mail className="h-5 w-5 shrink-0" strokeWidth={ICON_STROKE} aria-hidden />
            {c.email}
          </a>
          {/* Contact info only (Abraham): service area and hours live in their own sections; CF-3 switch (Off) adds them here */}
          {extra && extra.hours.length > 0 && (
            <ul className="mt-4 space-y-1 text-sm text-white/85" data-footer-hours>
              {extra.hours.map((h, i) => <li key={i}>{h}</li>)}
            </ul>
          )}
          {extra && extra.towns.length > 0 && <p className="mt-3 text-sm text-white/85" data-footer-area>{extra.towns.join(", ")}</p>}
        </div>
      </div>
      <div className="border-t border-white/15">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-5 text-sm text-white/75 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>© {year} {BUSINESS_NAME_NB}</span>
          <span className="flex flex-wrap gap-x-5 gap-y-2">
            <a href="/privacy" className="hover:text-hu-yellow">Privacy Policy</a>
            {termsLink && <a href="/terms" className="hover:text-hu-yellow">Terms and Conditions</a>}
            <a href="/sms-terms" className="hover:text-hu-yellow">SMS Terms</a>
            <a href="/text-alerts" className="hover:text-hu-yellow">Text Updates</a>
          </span>
        </div>
      </div>
    </footer>
  );
}
