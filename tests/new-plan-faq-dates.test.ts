import { describe, expect, it } from "vitest";
import { checkFaq, faqPage, parseFaq } from "@/lib/faq";
import { SETTING_DEFAULTS } from "@/lib/settings";

const FAQ = `Q: Do you deliver?
A: Yes, to every town we serve.

Q: Chanukah hours?
A: Open every night of Chanukah.
Dates: 2026-12-10 to 2026-12-18

Q: Summer boats?
A: Paddle boats from June.
Dates: 2027-06-01 to -`;
const preview = { VERCEL_ENV: "preview" };
const at = (d: string) => new Date(`${d}T12:00:00-05:00`);

describe("FAQ question dates (switch siteFaqDatesOn, Off)", () => {
  it("the dates line is read and never part of the answer", () => {
    const items = parseFaq(FAQ);
    expect(items[1]).toEqual({ q: "Chanukah hours?", a: "Open every night of Chanukah.", from: "2026-12-10", to: "2026-12-18" });
    expect(items[2]).toMatchObject({ from: "2027-06-01", to: null });
    expect(items.map((x) => x.a).join(" ")).not.toMatch(/Dates/);
  });
  it("Off (default): every question shows, as today", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteFaqDatesOn).toBe(false);
    expect(faqPage({ siteFaqOn: true, siteFaq: FAQ }, preview, at("2026-12-01"))!.items).toHaveLength(3);
  });
  it("On: a dated question shows only between its dates (New York days, both included)", () => {
    const s = { siteFaqOn: true, siteFaqDatesOn: true, siteFaq: FAQ };
    expect(faqPage(s, preview, at("2026-12-01"))!.items.map((x) => x.q)).toEqual(["Do you deliver?"]);
    expect(faqPage(s, preview, at("2026-12-10"))!.items.map((x) => x.q)).toEqual(["Do you deliver?", "Chanukah hours?"]);
    expect(faqPage(s, preview, at("2026-12-18"))!.items).toHaveLength(2);
    expect(faqPage(s, preview, at("2026-12-19"))!.items).toHaveLength(1);
    expect(faqPage(s, preview, at("2027-07-04"))!.items.map((x) => x.q)).toEqual(["Do you deliver?", "Summer boats?"]);
    // all questions out of their dates: no page (as with no questions)
    expect(faqPage({ ...s, siteFaq: "Q: a?\nA: b.\nDates: 2026-01-01 to 2026-01-02" }, preview, at("2026-12-01"))).toBeNull();
  });
  it("the check refuses bad dates", () => {
    expect(checkFaq(FAQ)).toBeNull();
    expect(checkFaq("Q: a?\nA: b.\nDates: 2026-13-01 to -")).toMatch(/write the dates/);
    expect(checkFaq("Q: a?\nA: b.\nDates: 2026-12-10 to 2026-12-01")).toMatch(/before the start/);
  });
});
