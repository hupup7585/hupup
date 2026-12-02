import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseOfferWordsDraft, OFFERS_PAGE_KEYS } from "@/lib/custom-offers";
import { OFFER_NOTES } from "@/lib/offers";
import { SETTING_DEFAULTS } from "@/lib/settings";

/*
 * Question 49 parked for Abraham (Dec 2, 2026): when the Thursday to Sunday times or the free Sunday count change, the
 * order note and the offer name still say today's words. Draft words can be saved on the Offers page; they are never
 * used until Abraham approves (then Claude connects them), so customers see exactly today's words.
 */
const today = { thuSunNote: OFFER_NOTES.thuSun, fourthSundayName: OFFER_NOTES.fourthSunday };

describe("draft words for the offers", () => {
  it("empty or broken: today's words; a draft is trimmed and kept short", () => {
    expect(SETTING_DEFAULTS.offerWordsDraft).toBe("");
    expect(parseOfferWordsDraft("", today)).toEqual(today);
    expect(parseOfferWordsDraft("{oops", today)).toEqual(today);
    const d = parseOfferWordsDraft(JSON.stringify({ thuSunNote: "  Thursday to Sunday: 2 times the rental ", fourthSundayName: "x".repeat(300) }), today);
    expect(d.thuSunNote).toBe("Thursday to Sunday: 2 times the rental");
    expect(d.fourthSundayName).toHaveLength(120);
  });
  it("is part of the Offers page Undo, and the draft is not read by any pricing or note code", () => {
    expect(OFFERS_PAGE_KEYS).toContain("offerWordsDraft");
    for (const f of ["src/lib/offers.ts", "src/lib/order-pricing.ts", "src/lib/second-day.ts", "src/lib/pay-breakdown.ts"]) expect(readFileSync(f, "utf8")).not.toContain("offerWordsDraft");
    const page = readFileSync("src/app/admin/(app)/offers/page.tsx", "utf8");
    expect(page).toContain("data-offer-words-draft");
    expect(page).toContain("saveOfferWordsDraftAction");
  });
});
