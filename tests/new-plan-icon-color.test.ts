import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { decidedCss, decidedLook } from "@/lib/decided-alternatives";

/* New plan, document difference 4 (D1 p10 black-and-white icons) as a choice (Abraham, Dec 3, 2026, 1:39 PM). */
describe("icon colors", () => {
  it("color by default: nothing added, today's look", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteIconColor).toBe("color");
    expect(decidedCss(decidedLook({}))).toBe("");
  });
  it("mono: black icons on white tiles; an unknown value keeps today's", () => {
    expect(decidedCss(decidedLook({ siteIconColor: "mono" }))).toContain("[data-icon-tile]{background:#FFFFFF!important;color:#111111!important");
    expect(decidedCss(decidedLook({ siteIconColor: "purple" }))).toBe("");
    expect(readFileSync("src/components/site/parts.tsx", "utf8")).toContain("aria-hidden data-icon-tile>");
  });
});
