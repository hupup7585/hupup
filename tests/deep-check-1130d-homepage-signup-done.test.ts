import { describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30 03:00 Z4 (W8 / D18 on the homepage): the homepage "Stay Informed" form said "Almost done! Check
 * your phone and reply YES" after every sign-up, though decision 17 signs the number up at once, and no text at all
 * goes to a number already on the list. It now shows the same approved lines as /text-alerts.
 */
const h = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), useActionState: () => [h.state, () => {}, false] }));
vi.mock("@/app/text-alerts/actions", () => ({ signUpForTexts: async () => ({}) }));

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import StayInformed from "@/components/site/StayInformed";
import { ALREADY_PROMO_LINE } from "@/lib/sms-consent-copy";
import { SITE_WORD_DEFAULTS } from "@/lib/site-words";

const page = (state: Record<string, unknown>, done?: { title: string; line: string }) => {
  h.state = state;
  return renderToStaticMarkup(createElement(StayInformed, { marketingText: "m", smsNumber: "(845) 415-7585", notActive: null, disabledReason: null, ...(done ? { done } : {}) })).replace(/&#x27;/g, "'");
};

describe("Z4: homepage sign-up done lines", () => {
  // Abraham, Nov 30, 2026, 10:16 PM ET (phone check): after the right code the page shows exactly his line (replaces the
  // done title and line here)
  it("a new number: Abraham's line after the code, never 'reply YES'", () => {
    const html = page({ ok: true, promo: true, verified: true });
    expect(html).toContain("Your phone number has successfully joined our promos.");
    expect(html).not.toContain(SITE_WORD_DEFAULTS.siteSignupDoneTitle);
    expect(html).not.toContain("reply YES");
    expect(html).not.toContain("Almost done");
  });
  it("his line is used even with other done words passed in", () => {
    const html = page({ ok: true, promo: true, verified: true }, { title: "T1", line: "L1" });
    expect(html).toContain("Your phone number has successfully joined our promos.");
    expect(html).not.toContain("L1");
  });
  it("a number already on the list: only the D18 line (no text was sent)", () => {
    const html = page({ ok: true, promo: true, alreadyPromo: true });
    expect(html).toContain(ALREADY_PROMO_LINE.replace(/'/g, "'"));
    expect(html).not.toContain(SITE_WORD_DEFAULTS.siteSignupDoneLine);
    expect(html).not.toContain("reply YES");
  });
});
