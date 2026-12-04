/**
 * A838 (Other, Dec 3, 2026): translations of the customer words, behind translationsOn (Off); used only once approved.
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { loadWords, word, clearWordsCache } from "@/lib/customer-words";
import { listTranslations, saveTranslation, translatableDefs, translatedWord, translationRules } from "@/lib/word-translations";

const ready = { translationsOn: true, translationLanguage: "Yiddish", translationsApproved: true };

describe("A838 translations", () => {
  it("Off, no language and not approved by default; only customer words (not staff-only) can be translated", () => {
    expect(SETTING_DEFAULTS.translationsOn).toBe(false);
    expect(SETTING_DEFAULTS.translationLanguage).toBe("");
    expect(SETTING_DEFAULTS.translationsApproved).toBe(false);
    expect(translationRules(SETTING_DEFAULTS as unknown as Record<string, unknown>)).toEqual({ on: false, language: "", ready: false });
    expect(translatableDefs().some((d) => d.section === "booktabs")).toBe(false);
    expect(translatableDefs().length).toBeGreaterThan(10);
  });

  it("a translation keeps the needed blanks; unknown ids are refused; saving is logged", async () => {
    expect(await saveTranslation("invoice.emailSubject", "Rechnung", { userId: 1 })).toMatch(/\{number\}/);
    expect(await saveTranslation("no.such", "x", { userId: 1 })).toBe("Unknown text.");
    expect(await saveTranslation("invoice.emailSubject", "Rechnung {number}", { userId: 1 })).toBeNull();
    expect((await listTranslations()).get("invoice.emailSubject")).toBe("Rechnung {number}");
    const log = await db.select().from(schema.auditLog);
    expect(log.map((l) => l.action)).toContain("words.translation_saved");
  });

  it("used only when on, named and approved; the English words never change", async () => {
    const saved = await listTranslations();
    expect(translatedWord("invoice.emailSubject", translationRules({ ...ready, translationsApproved: false }), saved, { number: 7 })).toBeNull();
    expect(translatedWord("invoice.emailSubject", translationRules({ ...ready, translationLanguage: "" }), saved, { number: 7 })).toBeNull();
    expect(translatedWord("invoice.emailSubject", translationRules(ready), saved, { number: 7 })).toBe("Rechnung 7");
    expect(translatedWord("invoice.businessName", translationRules(ready), saved)).toBeNull(); // none written: English
    clearWordsCache();
    await loadWords();
    expect(word("invoice.emailSubject", { number: 7 })).not.toContain("Rechnung");
  });

  it("empty removes it", async () => {
    expect(await saveTranslation("invoice.emailSubject", "  ", { userId: 1 })).toBeNull();
    expect((await listTranslations()).has("invoice.emailSubject")).toBe(false);
  });

  it("the page and the action are Owner only and check the switch", () => {
    const page = readFileSync("src/app/admin/(app)/owner-settings/words/translations/page.tsx", "utf8");
    const act = readFileSync("src/app/admin/(app)/owner-settings/words/translations/actions.ts", "utf8");
    expect(page).toContain("await requireOwner(");
    expect(page).toContain("!rules.on");
    expect(act).toContain("await requireOwner(");
    expect(act).toContain("Translations are Off (Settings).");
  });
});
