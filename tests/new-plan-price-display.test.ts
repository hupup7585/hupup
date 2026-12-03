import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { DRAFT_PRICE_WORDS, priceDisplayMode, priceLine } from "@/lib/price-display";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { isMoneyKey } from "@/lib/option-layers";

/* New plan P1-9 (Website-First p4 C; Dec 3, 2026): every price display option, today's the default. */
const live = { VERCEL_ENV: "production" };
const preview = { VERCEL_ENV: "preview" };
describe("price display", () => {
  it("default = today: as the prices switch (off = nothing, on = the exact price)", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).sitePriceDisplay).toBe("switch");
    expect(priceDisplayMode({})).toBe("switch");
    expect(priceLine({}, 12500, live)).toBeNull();
    expect(priceLine({ sitePageItemPricesOn: true }, 12500, live)).toBe("$125");
  });
  it("none and exact", () => {
    expect(priceLine({ sitePriceDisplay: "none", sitePageItemPricesOn: true }, 12500, live)).toBeNull();
    expect(priceLine({ sitePriceDisplay: "exact" }, 12500, live)).toBe("$125");
  });
  it("Call for pricing and From: draft words on the preview only; the live site needs the Owner's words", () => {
    expect(priceLine({ sitePriceDisplay: "call" }, 12500, preview)).toBe(DRAFT_PRICE_WORDS.call);
    expect(priceLine({ sitePriceDisplay: "call" }, 12500, live)).toBeNull();
    expect(priceLine({ sitePriceDisplay: "call", sitePriceCallWords: "Call Us for a Price" }, 12500, live)).toBe("Call Us for a Price");
    expect(priceLine({ sitePriceDisplay: "from" }, 12500, preview)).toBe("From $125");
    expect(priceLine({ sitePriceDisplay: "from" }, 12500, live)).toBeNull();
    expect(priceLine({ sitePriceDisplay: "from", sitePriceFromWord: "Starting at" }, 12500, live)).toBe("Starting at $125");
  });
  it("is Owner only in the option rules, and both price places use it", () => {
    expect(isMoneyKey("sitePriceDisplay")).toBe(true);
    for (const f of ["src/app/p/[slug]/page.tsx", "src/app/rentals/[item]/page.tsx"]) expect(readFileSync(f, "utf8")).toContain("priceLine(");
  });
  it("an item with no price ($0) never shows $0 (long list A)", () => {
    for (const m of ["exact", "from", "switch"]) expect(priceLine({ sitePriceDisplay: m, sitePageItemPricesOn: true }, 0, { VERCEL_ENV: "preview" })).toBeNull();
    expect(priceLine({ sitePriceDisplay: "call" }, 0, { VERCEL_ENV: "preview" })).not.toBeNull();
  });
});
