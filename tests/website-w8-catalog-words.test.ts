import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SITE_WORD_DEFAULTS, siteWordsFrom } from "@/lib/site-words";
import { specFor } from "@/lib/config-registry";
import { configExplanation } from "@/lib/config-explanations";
import { CATALOG_EMAIL_BUTTON, CATALOG_FORM_DRAFT, CATALOG_TEXT_BUTTON, CATALOG_TEXT_CONSENT, CATALOG_TEXT_FINE_PRINT } from "@/lib/catalog-request-copy";

/*
 * Website Phase W8 (Admin handoff, website part, Nov 30, 2026): the catalog card's buttons, box hints and messages are
 * Admin settings (customer words, group "Website: catalog card"), starting as today's exact words, each with a
 * plain-English explanation. The consent line and the fine print stay in code (the opt-in record).
 */
const W8 = {
  siteCatalogEmailButton: CATALOG_EMAIL_BUTTON,
  siteCatalogTextButton: CATALOG_TEXT_BUTTON,
  siteCatalogEmailHint: CATALOG_FORM_DRAFT.placeholder,
  siteCatalogPhoneHint: CATALOG_FORM_DRAFT.phonePlaceholder,
  siteCatalogSent: CATALOG_FORM_DRAFT.sent,
  siteCatalogTextSent: CATALOG_FORM_DRAFT.textSent,
  siteCatalogAgain: CATALOG_FORM_DRAFT.again,
  siteCatalogTextAgain: CATALOG_FORM_DRAFT.textAgain,
  siteCatalogBadEmail: CATALOG_FORM_DRAFT.bad,
  siteCatalogBadPhone: CATALOG_FORM_DRAFT.badPhone,
  siteCatalogFailed: CATALOG_FORM_DRAFT.failed,
};

describe("website Phase W8: catalog card words in Admin", () => {
  it("the starting words are exactly today's words", () => {
    for (const [k, v] of Object.entries(W8)) expect(SITE_WORD_DEFAULTS[k as keyof typeof W8], k).toBe(v);
    expect(siteWordsFrom({}).catalog).toMatchObject({ email: "Email Me the Catalog", text: "Text Me the Catalog", failed: "Sorry, we could not send it right now. Please call us at (845) 777-7585." });
  });
  it("each is editable as customer words in its own group, with a plain-English explanation", () => {
    for (const k of Object.keys(W8)) {
      expect(specFor(k), k).toMatchObject({ mode: "edit", wording: true, group: "Website: catalog card" });
      expect(configExplanation(k)?.what, k).toMatch(/now \\"|now "/);
    }
  });
  it("a published message is what the visitor sees", () => {
    expect(siteWordsFrom({ siteCatalogSent: "Sent! Look in your inbox." }).catalog.sent).toBe("Sent! Look in your inbox.");
  });
  it("the card and its actions use the Admin words; the consent line and fine print stay in code", () => {
    const actions = readFileSync("src/app/catalog-actions.ts", "utf8");
    expect(actions).not.toContain("CATALOG_FORM_DRAFT.");
    for (const f of ["failed", "sent", "badEmail", "again", "textSent", "badPhone", "textAgain"]) expect(actions, f).toContain(`(await catalogWords()).${f}`);
    const card = readFileSync("src/components/site/CatalogRequest.tsx", "utf8");
    for (const s of ["{titleCase(words.email)}", "{titleCase(words.text)}", "placeholder={words.emailHint}", "placeholder={words.phoneHint}", "CATALOG_TEXT_CONSENT", "CATALOG_TEXT_FINE_PRINT"]) expect(card, s).toContain(s);
    expect(readFileSync("src/app/page.tsx", "utf8")).toContain('<CatalogRequest codeWords={await (await import("@/lib/signup-code-mode")).codeWordsNow()} words={c.words.catalog} textMode='); // WB-36: the catalog text way; WB-34: the code box words
    expect([CATALOG_TEXT_CONSENT, CATALOG_TEXT_FINE_PRINT].every(Boolean)).toBe(true);
  });
});
