import { describe, expect, it, vi } from "vitest";

/*
 * Deep check W-01 / WB-33 (Dec 2, 2026): the website promotions box signs up right away (decision 17), so its words must
 * not promise a YES reply. New words are a draft in Admin; today's words show until they are approved and switched on.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { checkWebPromoConsent, websitePromoConsent } from "@/lib/website-promo-consent";
import { webConsentCopy } from "@/lib/sms-terms-v2";

const NEW = "Yes, sign me up for Hup Up Attractions text offers: seasonal offers, discount codes, and rental deals, up to 5 per calendar year. Consent is not a condition of purchase. Message and data rates may apply. Reply STOP to cancel, or HELP for help.";

describe("website promotions box words", () => {
  it("default: today's words and version", async () => {
    const w = await websitePromoConsent();
    expect(w).toEqual({ marketing: webConsentCopy().marketing, version: webConsentCopy().version, isNew: false });
  });
  it("new words must not promise a YES reply and must keep what the texting approval checks", () => {
    expect(checkWebPromoConsent(NEW)).toBeNull();
    expect(checkWebPromoConsent(NEW + " I am signed up only when I reply YES.")).toMatch(/YES/);
    expect(checkWebPromoConsent("Sign me up. Reply STOP to cancel.")).toMatch(/HELP/);
    expect(checkWebPromoConsent("")).toBeNull();
  });
  it("saved words alone change nothing; with the switch on they show with their own version", async () => {
    await saveSetting("webConsentMarketingWeb" as never, NEW as never);
    expect((await websitePromoConsent()).isNew).toBe(false);
    await saveSetting("webConsentMarketingWebOn" as never, true as never);
    const w = await websitePromoConsent();
    expect(w.marketing).toBe(NEW);
    expect(w.isNew).toBe(true);
    expect(w.version).toMatch(new RegExp(`^${webConsentCopy().version}-web-[0-9a-f]{8}$`));
    expect(w.marketing).not.toMatch(/reply\s+YES/i); // the words match the real flow (signed up at once)
    await saveSetting("webConsentMarketingWebOn" as never, false as never);
  });
  it("the website sign-up places use it; the pay page and New booking keep their own (YES) words", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/text-alerts/page.tsx", "utf8")).toContain("marketingText={promoWords}");
    expect(readFileSync("src/app/page.tsx", "utf8")).toContain("websitePromoConsent()).marketing");
    expect(readFileSync("src/app/text-alerts/actions.ts", "utf8")).toContain("wordingVersion: webPromo.version");
  });
});
