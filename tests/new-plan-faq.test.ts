import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { DRAFT_FAQ_WORDS, FAQ_SEARCH_FROM, checkFaq, checkFaqWords, faqJsonLdFor, faqMatches, faqPage, faqSearchFrom, parseFaq } from "@/lib/faq";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* New plan P1-11 (Website-First p4 H; Dec 3, 2026): the questions and answers page with search. */
const faq = "Q: Do you deliver to Monroe?\nA: Yes, we deliver to Monroe and nearby towns.\n\nQ: What if it rains?\nA: Call us and we will talk it over.";
describe("questions and answers page", () => {
  it("off by default; no page without questions", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteFaqOn).toBe(false);
    expect(faqPage({ siteFaq: faq }, {})).toBeNull();
    expect(faqPage({ siteFaqOn: true }, {})).toBeNull();
  });
  it("preview: draft page words; live: only with the Owner's page words", () => {
    expect(faqPage({ siteFaqOn: true, siteFaq: faq }, { VERCEL_ENV: "preview" })?.words.heading).toBe(DRAFT_FAQ_WORDS.heading);
    expect(faqPage({ siteFaqOn: true, siteFaq: faq }, { VERCEL_ENV: "production" })).toBeNull();
    expect(faqPage({ siteFaqOn: true, siteFaq: faq, siteFaqWords: "heading: Common Questions" }, { VERCEL_ENV: "production" })?.words.heading).toBe("Common Questions");
  });
  it("reads Q and A pairs and checks them in plain words", () => {
    expect(parseFaq(faq)).toEqual([
      { q: "Do you deliver to Monroe?", a: "Yes, we deliver to Monroe and nearby towns." },
      { q: "What if it rains?", a: "Call us and we will talk it over." },
    ]);
    expect(checkFaq(faq)).toBeNull();
    expect(checkFaq("Do you deliver?")).toMatch(/Q: the question/);
    expect(checkFaq("Q: <b>\nA: x")).toMatch(/Plain words/);
    expect(checkFaq("Q: Middletown?\nA: yes")).toMatch(/Middletown/);
    expect(checkFaqWords("heading: Questions")).toBeNull();
    expect(checkFaqWords("title: x")).toMatch(/heading, intro/);
  });
  it("search: every word, in the question or the answer; search box from 11 questions", () => {
    const items = parseFaq(faq);
    expect(faqMatches(items, "rain")).toHaveLength(1);
    expect(faqMatches(items, "deliver monroe")).toHaveLength(1);
    expect(faqMatches(items, "deliver rain")).toHaveLength(0);
    expect(faqMatches(items, "  ")).toHaveLength(2);
    expect(FAQ_SEARCH_FROM).toBe(11);
    expect(faqSearchFrom({})).toBe(11); // long list C: an Admin number
    expect(faqSearchFrom({ siteFaqSearchFrom: "5" })).toBe(5);
    expect(faqSearchFrom({ siteFaqSearchFrom: "0" })).toBe(11);
  });
  it("Google's question data matches the page; one H1; listed in the sitemap only while shown", () => {
    expect(faqJsonLdFor(parseFaq(faq)).mainEntity).toHaveLength(2);
    expect(readFileSync("src/app/faq/page.tsx", "utf8").match(/<h1/g)).toHaveLength(1);
    expect(readFileSync("src/app/sitemap.ts", "utf8")).toMatch(/faqPage\(s\) \? \["\/faq"\]/);
  });
});
