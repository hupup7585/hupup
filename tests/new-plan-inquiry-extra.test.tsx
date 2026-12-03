import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { DRAFT_EXTRA_WORDS, checkExtraWords, extraDetails, inquiryExtra } from "@/lib/inquiry-extra";

/* New plan, difference 5 (Customer App p2 fields) and the party planner form, as a switch (Abraham, Dec 3, 2026,
   1:39 PM). Off = today's short form; labels draft (preview only). */
const prod = { VERCEL_ENV: "production" };
const form = (o: Record<string, string>) => (k: string) => (k in o ? o[k] : null);

describe("extra inquiry questions", () => {
  it("Off by default; live site only with every label the Owner's", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.siteInquiryExtraOn, d.siteInquiryExtraWords]).toEqual([false, ""]);
    expect(inquiryExtra({}, {})).toBeNull();
    expect(inquiryExtra({ siteInquiryExtraOn: true }, { VERCEL_ENV: "preview" })).toEqual(DRAFT_EXTRA_WORDS);
    expect(inquiryExtra({ siteInquiryExtraOn: true, siteInquiryExtraWords: "onSite: Who will be there?" }, prod)).toBeNull();
    const all = Object.entries(DRAFT_EXTRA_WORDS).map(([k, v]) => `${k}: ${v}`).join("\n");
    expect(inquiryExtra({ siteInquiryExtraOn: true, siteInquiryExtraWords: all }, prod)).toEqual(DRAFT_EXTRA_WORDS);
  });
  it("the box must be ticked; the answers become an Extra details block (choices in words, numbers cleaned)", () => {
    expect(extraDetails(form({}), DRAFT_EXTRA_WORDS)).toMatchObject({ ok: false, field: "xAck" });
    const r = extraDetails(form({ xAck: "on", xOnSite: "Sara 845-555-0100", xQuantity: "2", xDelivery: "drop", xSurface: "grass", xPower: "unsure", xAccess: "Gate code 12", xGuests: "abc" }), DRAFT_EXTRA_WORDS);
    expect(r.ok).toBe(true);
    const text = (r as { text: string }).text;
    expect(text).toContain("Extra details:");
    expect(text).toContain("On-site contact name and phone: Sara 845-555-0100");
    expect(text).toContain("How many of this rental?: 2");
    expect(text).toContain("Delivery: Please deliver and pick up");
    expect(text).toContain("Where will it go?: Grass");
    expect(text).toContain("Is there an outlet within 50 feet?: Not sure");
    expect(text).not.toContain("About how many guests"); // "abc" is not a number
    expect(extraDetails(form({ xAck: "on", xSurface: "lava" }), DRAFT_EXTRA_WORDS)).toMatchObject({ ok: true });
  });
  it("checks; the form, page and action use it (contact form only)", () => {
    expect(checkExtraWords("color: red")).toMatch(/Names/);
    expect(checkExtraWords("onSite: Who is there?")).toBeNull();
    expect(readFileSync("src/app/contact/InquiryForm.tsx", "utf8")).toContain('{extra && kind === "contact" && (');
    expect(readFileSync("src/app/contact/actions.ts", "utf8")).toContain("extraDetails(");
  });
});
