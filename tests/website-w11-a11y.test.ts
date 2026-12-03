import { describe, expect, it, vi } from "vitest";

/* Deep check W-11 (Dec 2, 2026): skip link and the sample number as an example, Off until the words are approved. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/app/fonts", () => ({ inter: { variable: "" }, poppins: { variable: "" } }));
vi.mock("@/app/text-alerts/actions", () => ({ signUpForTexts: async () => ({}), confirmSignUpCode: async () => ({}) }));

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { saveSetting } from "@/lib/settings";
import { PHONE_EXAMPLE_WORDS, SKIP_LINK_WORDS } from "@/lib/site-a11y";

const layout = async () => renderToStaticMarkup(await (await import("@/app/layout")).default({ children: createElement("main", { id: "main-content" }, "x") }));

describe("keyboard and screen-reader helps", () => {
  it("Off (default): no skip link, no example words", async () => {
    expect(await layout()).not.toContain(SKIP_LINK_WORDS);
    const SignUpForm = (await import("@/app/text-alerts/SignUpForm")).default;
    const html = renderToStaticMarkup(createElement(SignUpForm, { transactionalText: "t", marketingText: "m", smsNumber: "(845) 415-7585", disabledReason: null }));
    expect(html).not.toContain(PHONE_EXAMPLE_WORDS);
    expect(html).not.toContain("aria-describedby");
  });
  it("On: the skip link is first and points at the main part; the phone box describes the example", async () => {
    await saveSetting("siteA11yExtrasOn" as never, true as never);
    const html = await layout();
    expect(html.indexOf(SKIP_LINK_WORDS)).toBeLessThan(html.indexOf("main-content\">x"));
    expect(html).toContain('href="#main-content"');
    const SignUpForm = (await import("@/app/text-alerts/SignUpForm")).default;
    const form = renderToStaticMarkup(createElement(SignUpForm, { phoneExample: PHONE_EXAMPLE_WORDS, transactionalText: "t", marketingText: "m", smsNumber: "(845) 415-7585", disabledReason: null }));
    expect(form).toContain('aria-describedby="signup-phone-example"');
    expect(form).toContain(PHONE_EXAMPLE_WORDS);
    await saveSetting("siteA11yExtrasOn" as never, false as never);
  });
  it("every public page's main part has the skip link's target", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["src/app/page.tsx", "src/app/text-alerts/page.tsx", "src/components/site/LegalPage.tsx", "src/app/p/[slug]/page.tsx", "src/components/site/ErrorScreen.tsx"]) {
      expect(readFileSync(f, "utf8"), f).toContain('<main id="main-content"');
    }
  });
});
