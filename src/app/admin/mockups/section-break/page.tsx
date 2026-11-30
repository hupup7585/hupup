import Home from "@/app/page";
import { LOGO_SRC } from "@/components/site/parts";
import MockBanner from "../MockBanner";
import SectionBreaks from "./SectionBreaks";

export const dynamic = "force-dynamic";
export const metadata = { title: "Section Break: Every Spot | Hup Up Attractions" };

/** Abraham, Nov 30, 2026, 12:47 AM ET: the full current home page with the section break in every possible spot, numbered. */
export default async function SectionBreakEverySpot() {
  return (
    <div>
      <MockBanner title="Section break in every possible spot" note="The real home page with the logo-mock-up item 4 break between every two sections, each numbered. Not on the live site." />
      <div data-sb-root>
        <Home />
      </div>
      <SectionBreaks logoSrc={LOGO_SRC} />
    </div>
  );
}
