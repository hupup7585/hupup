import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ServiceAreaC from "@/components/site/ServiceAreaC";
import { SERVICE_AREA } from "@/lib/site-copy";
import { siteWordsFrom } from "@/lib/site-words";

/*
 * Abraham (Nov 30, 2026, 11:16 PM ET, via Hark): the delivery-price block in the home page's Service Area section is
 * off again; the section is back to the way it was before 6eaf41fa added the prices (its line "All in Orange County,
 * NY. Delivery fee applies, call for pricing."). The kicker color fix and today's capitals stay.
 */
const c = {
  serviceArea: SERVICE_AREA,
  phoneE164: "+18457777585",
  words: siteWordsFrom({}), // the starting words (Admin-editable since website W7)
} as never;
const html = renderToStaticMarkup(createElement(ServiceAreaC, { c })).replace(/&#x27;/g, "'").replace(/ /g, " ");

describe("home page Service Area: no delivery prices", () => {
  it("none of the price lines are shown", () => {
    for (const gone of [
      "Delivery charges, one charge per order:",
      "Bounce houses: $10 in Kiryas Joel",
      "Laser tag: $15 in Kiryas Joel",
      "Paddle boats: $10 in Kiryas Joel",
      "Ocean balls: free delivery.",
      "Orders with laser tag pay the laser tag price.",
    ])
      expect(html).not.toContain(gone);
    expect(html).not.toMatch(/\$\d/);
    expect(html).not.toContain("data-delivery-charges");
  });

  it("the line under the towns is back exactly as before the prices (6eaf41fa^)", () => {
    expect(html).toContain(`All in ${SERVICE_AREA.region}. Delivery fee applies, call for pricing.`);
    const before = '<p className="mt-5 border-t-2 border-hu-deep/10 pt-4 text-base lg:mt-auto font-medium leading-7">{noLonelyWord(c.areaLine ?? `All in ${c.serviceArea.region}. ${DELIVERY_FEE_SHORT}`)}</p>'; // WB-39: Admin may change it; default = this line
    expect(readFileSync("src/components/site/ServiceAreaC.tsx", "utf8")).toContain(before);
  });

  it("the kicker color fix and the capitals stay", () => {
    expect(html).toMatch(/text-hu-deep\/85" data-kicker="true">Right to Your Door</);
    expect(html).not.toMatch(/uppercase/);
  });
});
