import Home from "@/app/page";
import { LOGO_SRC } from "@/components/site/parts";
import MockBanner from "../MockBanner";
import SectionBreaks from "../section-break/SectionBreaks";
import { BREAK_SPOTS, RECOMMENDED_SPOT } from "../section-break/spots";

export const dynamic = "force-dynamic";
export const metadata = { title: "Section Break: Recommended Spot | Hup Up Attractions" };

/** Abraham, Nov 30, 2026, 12:49 AM ET: the break in ONE place only, the recommended spot. */
export default async function SectionBreakPick() {
  return (
    <div>
      <MockBanner title={`Section break in one spot (Break ${RECOMMENDED_SPOT})`} note={`Only between ${BREAK_SPOTS[RECOMMENDED_SPOT - 1]}. Not on the live site.`} />
      <div data-sb-root>
        <Home />
      </div>
      <SectionBreaks logoSrc={LOGO_SRC} only={RECOMMENDED_SPOT} />
    </div>
  );
}
