import { describe, expect, it } from "vitest";
import { websiteHold } from "@/lib/website-hold";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* WB-41: how long website orders would hold items before payment (once a website checkout exists). */
describe("WB-41: website order hold", () => {
  const base = { phoneLinkHoldMinutes: "10", adminLinkHoldMinutes: "25", websiteHoldMinutes: "15" };
  it("(a) default: as a phone-line link, 10 minutes from the order", () => {
    expect(websiteHold({ ...SETTING_DEFAULTS } as never)).toEqual({ mode: "phone", minutes: 10, startsAt: "order" });
  });
  it("(b) as Admin New booking, 25 minutes", () => expect(websiteHold({ ...base, websiteHoldMode: "admin" }).minutes).toBe(25));
  it("(c) own minutes, never below 2", () => {
    expect(websiteHold({ ...base, websiteHoldMode: "own" }).minutes).toBe(15);
    expect(websiteHold({ ...base, websiteHoldMode: "own", websiteHoldMinutes: "1" }).minutes).toBe(2);
  });
  it("(d) only from Continue to Secure Payment", () => expect(websiteHold({ ...base, websiteHoldMode: "continue" })).toEqual({ mode: "continue", minutes: 10, startsAt: "continue" }));
  it("an unknown choice falls back to today", () => expect(websiteHold({ ...base, websiteHoldMode: "x" }).mode).toBe("phone"));
});
