import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { inquiryFormOn, inquiryWordsFor } from "@/lib/inquiries";
import { DRAFT_INQUIRY_WORDS } from "@/lib/inquiry-copy";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* New plan P1-6 (Website-First p3 A; Dec 3, 2026): the home page line for schools, corporate and organizations. */
describe("organizations line on the home page", () => {
  it("off by default, and shows only while the organizations form shows", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteOrgCalloutOn).toBe(false);
    const src = readFileSync("src/app/page.tsx", "utf8");
    expect(src).toContain('st.siteOrgCalloutOn !== true || !inquiryFormOn("organization", st)');
    expect(src).toContain('href="/contact/organizations"');
    expect(inquiryFormOn("organization", { siteOrgCalloutOn: true }, { VERCEL_ENV: "preview" })).toBe(false);
  });
  it("its words are draft until the Owner saves his own", () => {
    expect(inquiryWordsFor({}).orgCallout).toBe(DRAFT_INQUIRY_WORDS.orgCallout);
    expect(inquiryWordsFor({ siteInquiryWords: "orgCallout: Schools and camps, call us." }).orgCallout).toBe("Schools and camps, call us.");
  });
});
