import { MapPin, Truck } from "lucide-react";
import type { SiteContent } from "@/lib/site-content";
import { titleCase } from "@/lib/title-case";
import { DELIVERY_FEE_SHORT, SERVICE_AREA_MAP_URL, noLonelyWord } from "@/lib/site-copy";
import { CallButton, ICON_STROKE, IconTile, SectionTitle } from "./parts";
import { AREA_CARD_CLASS } from "@/lib/site-logo-look";

/**
 * Hero-board look (Abraham): one solid navy border, the same thickness on every side (even edge contrast, 19b49c6),
 * plus the same solid navy offset shadow as the hero "Call to book" card.
 */
const CARD_C = "relative flex flex-col rounded-[2rem] border-4 border-hu-deep bg-white p-6 shadow-[8px_8px_0_#123D73] sm:p-8";
const EYEBROW = "text-sm font-extrabold tracking-[0.18em] text-hu-deep/70"; // white card: the kicker's soft color (KICKER_COLOR.white)

/**
 * Service Area on the home page (Option C, approved by Abraham; also shown on /mockups/service-area): both cards styled like the hero call-to-book board (even border),
 * light-blue icon tiles beside each line, thin dividers (no badge on this card, Abraham). Same wording as the live section.
 */
export default function ServiceAreaC({ c, badge }: { c: SiteContent; badge?: string }) {
  // WB-38: the card style chosen in Admin (today = this hero card style, Option C)
  const style = c.areaCardStyle ?? "today";
  const CARD = style === "today" ? CARD_C : AREA_CARD_CLASS[style];
  return (
    <section id={badge ? undefined : "service-area"} data-sa-option={style === "today" ? "C" : style} className="scroll-mt-20 bg-hu-sky py-14 sm:py-16">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        {badge && <p className="mb-6 inline-block rounded-full bg-hu-deep px-4 py-1.5 text-sm font-bold text-white">{badge}</p>}
        <SectionTitle kicker={c.words.sections.areaKicker} title={titleCase(c.words.sections.areaTitle)} on="sky" />
        <div data-sa-layout className="mt-8 grid gap-8 lg:grid-cols-[5fr_7fr] lg:items-stretch">
          <div className={CARD}>
            <p className={EYEBROW}>{titleCase(c.serviceArea.mainLabel)}</p>
            <ul className="mt-4 divide-y-2 divide-hu-deep/10 border-t-2 border-hu-deep/10">
              <li className="flex items-center gap-4 py-4">
                <IconTile icon={MapPin} tone="sky" />
                <span>
                  <a
                    href={SERVICE_AREA_MAP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${c.serviceArea.main}: open in Google Maps (opens in a new tab)`}
                    data-service-area-map
                    className="block text-3xl font-extrabold leading-tight underline-offset-4 hover:underline focus-visible:underline sm:text-4xl"
                  >
                    {c.serviceArea.main}
                  </a>
                  <span className="block text-base font-medium text-hu-deep/80">{c.serviceArea.mainSub}</span>
                </span>
              </li>
              <li className="flex items-center gap-4 py-4">
                <IconTile icon={Truck} tone="sky" />
                <span className="text-lg font-bold">{noLonelyWord(c.words.serviceAreaDeliveryNote)}</span>
              </li>
            </ul>
            <CallButton phone={c.phoneE164} className="mt-6 self-start lg:mt-auto" />
          </div>

          <div className={CARD}>
            <p className={EYEBROW}>{titleCase(c.serviceArea.alsoTitle)}</p>
            {/* 2 per row on phones, 3 per row from 768px; every tile the same size */}
            <ul data-town-grid className="mt-4 grid auto-rows-fr grid-cols-2 gap-3 border-t-2 border-hu-deep/10 pt-4 md:grid-cols-3">
              {c.serviceArea.also.map((town) => (
                <li key={town} className="flex h-full min-h-[4.5rem] items-center justify-center rounded-2xl border-2 border-hu-deep/15 bg-white px-1.5 py-3.5 text-center sm:px-3">
                  <span className="text-[15px] font-bold leading-snug min-[400px]:text-base">
                    {town.includes(" and ") ? (
                      <>
                        {town.split(" and ")[0]} and
                        <span className="block">{town.split(" and ")[1]}</span>
                      </>
                    ) : (
                      town
                    )}
                  </span>
                </li>
              ))}
            </ul>
            {/* New plan P1-13: the ZIP codes served (none today) */}
            {c.serviceArea.zips && (
              <p data-area-zips className="mt-4 border-t-2 border-hu-deep/10 pt-4 text-base font-semibold">
                {c.serviceArea.zips.label}: {c.serviceArea.zips.zips.join(", ")}
              </p>
            )}
            {/* Abraham, Nov 30, 2026, 11:16 PM ET: the delivery prices are off this section again; the line as it was before them (6eaf41fa^) */}
            <p className="mt-5 border-t-2 border-hu-deep/10 pt-4 text-base lg:mt-auto font-medium leading-7">{noLonelyWord(c.areaLine ?? `All in ${c.serviceArea.region}. ${DELIVERY_FEE_SHORT}`)}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
