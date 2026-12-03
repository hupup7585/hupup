import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { offerNumberCheck, offerWordsFromNumber, phoneDiscountAllowed, whichDiscountLines, discountNameSpoken } from "@/lib/pa-options";
import { PROMPTS, promptWaiting } from "@/lib/ivr/prompts";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* Pricing audit PA-07, PA-08 and PA-10 (Dec 3, 2026): Owner selectors, each starting at today's behavior. */
const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");

describe("PA-07: when box 156 says the customer discount", () => {
  const pct = { spoken: "10 percent", beforeCents: 1 };
  const usd = { spoken: "twenty five dollars", beforeCents: 1 };
  it("always (today): both kinds are said", () => {
    expect(SETTING_DEFAULTS.phoneDiscountSay).toBe("always");
    expect(phoneDiscountAllowed(pct, {})).toBe(pct);
    expect(phoneDiscountAllowed(usd, { phoneDiscountSay: "always" })).toBe(usd);
  });
  it("percentOnly: only a percent discount; adminOnly: never on the phone", () => {
    expect(phoneDiscountAllowed(pct, { phoneDiscountSay: "percentOnly" })).toBe(pct);
    expect(phoneDiscountAllowed(usd, { phoneDiscountSay: "percentOnly" })).toBeNull();
    expect(phoneDiscountAllowed(pct, { phoneDiscountSay: "adminOnly" })).toBeNull();
    expect(phoneDiscountAllowed(null, {})).toBeNull();
  });
  it("the checkout uses it, and the old on/off switch still works", () => {
    expect(flow).toContain("phoneDiscountAllowed(customerDiscountLine(");
    expect(flow).toContain('if (disc && (settings as { phoneSaysDiscount?: unknown }).phoneSaysDiscount !== false) sp(vr, ctx, "box156"');
  });
});

describe("PA-08: offer words when an offer number changes", () => {
  it("fixed (today) and fromNumber never stop a save", () => {
    expect(SETTING_DEFAULTS.offerWordsOnNumberChange).toBe("fixed");
    expect(offerNumberCheck({ thuSunTimes: "2" }, {})).toEqual({ refuse: null, warn: null });
    expect(offerNumberCheck({ thuSunTimes: "2" }, { offerWordsOnNumberChange: "fromNumber" })).toEqual({ refuse: null, warn: null });
  });
  it("warn saves with a warning; refuse saves nothing; the numbers the words were written for are fine", () => {
    expect(offerNumberCheck({ thuSunTimes: "2" }, { offerWordsOnNumberChange: "warn" }).warn).toMatch(/Thursday to Sunday times/);
    expect(offerNumberCheck({ fourthSundayAfter: "4" }, { offerWordsOnNumberChange: "refuse" }).refuse).toMatch(/Sundays in a row/);
    expect(offerNumberCheck({ thuSunTimes: "1.5", fourthSundayAfter: "3", laserPackEvery: "4" }, { offerWordsOnNumberChange: "refuse" })).toEqual({ refuse: null, warn: null });
  });
  it("draft words built from the numbers (Admin only)", () => {
    expect(offerWordsFromNumber({ thuSunTimes: "2", fourthSundayAfter: "4" })).toEqual({ thuSun: "Thursday to Sunday: 2 times the rental", fourthSunday: "5th Sunday free" });
    expect(offerWordsFromNumber({})).toEqual({ thuSun: "Thursday to Sunday: 1.5 times the rental", fourthSunday: "4th Sunday free" });
    expect(offerWordsFromNumber({ fourthSundayAfter: "1" }).fourthSunday).toBe("2nd Sunday free");
    const actions = readFileSync("src/app/admin/(app)/offers/actions.ts", "utf8");
    expect(actions).toContain("offerNumberCheck(after, cur)");
    expect(readFileSync("src/app/admin/(app)/offers/page.tsx", "utf8")).toContain("data-offer-words-from-number");
  });
});

describe("PA-10: say which discount was used (draft lines)", () => {
  it("nothing (today) says nothing", () => {
    expect(SETTING_DEFAULTS.phoneSaysWhichDiscount).toBe("nothing");
    expect(whichDiscountLines("nothing", "Customer discount: 10% off", true)).toEqual({ used: null, leftOut: false });
  });
  it("applied names it; appliedAndLeftOut also says another was left out", () => {
    expect(whichDiscountLines("applied", "4th Sunday free", true)).toEqual({ used: "the free Sunday offer", leftOut: false });
    expect(whichDiscountLines("appliedAndLeftOut", "Customer discount: 10% off", true)).toEqual({ used: "your customer discount", leftOut: true });
    expect(whichDiscountLines("appliedAndLeftOut", "Customer discount: 10% off", false).leftOut).toBe(false);
    expect(discountNameSpoken(null)).toBeNull();
  });
  it("both lines are drafts waiting for Abraham (never played on the live phone), played through the draft path", () => {
    for (const k of ["which_discount_used", "which_discount_left_out"] as const) {
      expect((PROMPTS[k] as { pending?: boolean }).pending, k).toBe(true);
      expect(promptWaiting({}, k)).toBe(true);
      expect(flow).toContain(`spPreviewDraft(vr, ctx, "${k}"`);
    }
  });
});
