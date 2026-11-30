import { describe, expect, it, vi } from "vitest";

/*
 * Abraham, Nov 30, 2026, 12:29 AM ET (approved, final): the page right after a successful website text sign-up shows
 * exactly "Thank you, you are now signed up." and "A confirmation text is on its way. You may reply STOP at any time to
 * unsubscribe.", sentence case, editable in Admin (All settings, group "Website: text updates page") with a plain
 * explanation.
 */
const h = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), useActionState: () => [h.state, () => {}, false] }));
vi.mock("@/app/text-alerts/actions", () => ({ signUpForTexts: async () => ({}) }));

import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import SignUpForm from "@/app/text-alerts/SignUpForm";
import { SITE_WORD_DEFAULTS, checkSiteWords, siteWordsFrom } from "@/lib/site-words";
import { specFor } from "@/lib/config-registry";
import { configExplanation } from "@/lib/config-explanations";

const TITLE = "Thank you, you are now signed up.";
const LINE = "A confirmation text is on its way. You may reply STOP at any time to unsubscribe.";
const page = (state: Record<string, unknown>, done?: { title: string; line: string }) => {
  h.state = state;
  return renderToStaticMarkup(createElement(SignUpForm, { transactionalText: "t", marketingText: "m", smsNumber: "(845) 415-7585", disabledReason: null, v3: true, ...(done ? { done } : {}) }));
};

describe("text updates page after signing up (Abraham, Nov 30, 12:29 AM)", () => {
  it("his exact two lines are the starting words", () => {
    expect(SITE_WORD_DEFAULTS.siteSignupDoneTitle).toBe(TITLE);
    expect(SITE_WORD_DEFAULTS.siteSignupDoneLine).toBe(LINE);
    expect(siteWordsFrom({})).toMatchObject({ signupDoneTitle: TITLE, signupDoneLine: LINE });
  });

  it("after a sign-up the page shows exactly those two lines, and none of the old ones", () => {
    for (const state of [{ ok: true, promo: true }, { ok: true, orders: true }, { ok: true, orders: true, promo: true }]) {
      const html = page(state, { title: TITLE, line: LINE });
      expect(html).toContain(`data-signup-done-title="true">${TITLE}</p>`);
      expect(html).toContain(`data-signup-done-line="true">${LINE}</p>`);
      for (const old of ["you’re signed up", "We just texted you", "Almost done", "Check your phone"]) expect(html).not.toContain(old);
    }
    expect(page({ ok: true, promo: true })).toContain(TITLE); // the form's own fallback is the same words
  });

  it("the page uses the words published in Admin", () => {
    const w = siteWordsFrom({ siteSignupDoneTitle: "Thank you for signing up.", siteSignupDoneLine: "Your confirmation text is on its way." });
    expect(w).toMatchObject({ signupDoneTitle: "Thank you for signing up.", signupDoneLine: "Your confirmation text is on its way." });
    const html = page({ ok: true, promo: true }, { title: w.signupDoneTitle, line: w.signupDoneLine });
    expect(html).toContain("Thank you for signing up.");
    expect(html).not.toContain(TITLE);
    expect(readFileSync("src/app/text-alerts/page.tsx", "utf8")).toContain("done={{ title: c.words.signupDoneTitle, line: c.words.signupDoneLine }}");
  });

  it("editable in Admin as customer words, with a plain explanation and a check", () => {
    for (const k of ["siteSignupDoneTitle", "siteSignupDoneLine"]) {
      expect(specFor(k), k).toMatchObject({ mode: "edit", wording: true, group: "Website: text updates page" });
      const e = configExplanation(k)!;
      expect(e.what.length, k).toBeGreaterThan(20);
      expect(e.where, k).toContain("/text-alerts");
    }
    expect(checkSiteWords("siteSignupDoneTitle", "")).toMatch(/cannot be empty/);
    expect(checkSiteWords("siteSignupDoneLine", "<b>x</b>")).toMatch(/Plain words only/);
  });

  it("the home page Stay Informed box (the same website sign-up): his two lines after signing up, his D18 line when already signed up, never 'Almost done ... reply YES'", async () => {
    const { default: StayInformed } = await import("@/components/site/StayInformed");
    const box = (state: Record<string, unknown>, done?: { title: string; line: string }) => {
      h.state = state;
      return renderToStaticMarkup(createElement(StayInformed, { marketingText: "m", smsNumber: "(845) 415-7585", notActive: null, disabledReason: null, ...(done ? { done } : {}) }));
    };
    const signed = box({ ok: true, promo: true });
    expect(signed).toContain(`data-signup-done-title="true">${TITLE}</p>`);
    expect(signed).toContain(`data-signup-done-line="true">${LINE}</p>`);
    const already = box({ ok: true, alreadyPromo: true });
    expect(already).toContain("This phone number is already signed up for our text offers.");
    expect(already).not.toContain(TITLE);
    for (const html of [signed, already]) for (const old of ["Almost done", "reply YES", "Check your phone"]) expect(html).not.toContain(old);
    expect(box({ ok: true, promo: true }, { title: "Words from Admin.", line: "Second line from Admin." })).toContain("Words from Admin.");
    expect(readFileSync("src/app/page.tsx", "utf8")).toContain("done={{ title: c.words.signupDoneTitle, line: c.words.signupDoneLine }} />");
  });
});
