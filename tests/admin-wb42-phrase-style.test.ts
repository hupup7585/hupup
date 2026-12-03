import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { shownPhrase } from "@/lib/switch-phrase";

/* WB-42 (Dec 2, 2026): typed safety words shown in capitals (today) or Title Case; any case is accepted. */
describe("WB-42: safety words", () => {
  it("caps (default) and title", () => {
    expect(shownPhrase("TURN ON CALL RECORDING", undefined)).toBe("TURN ON CALL RECORDING");
    expect(shownPhrase("TURN ON CALL RECORDING", "title")).toBe("Turn on Call Recording");
    expect(shownPhrase("USE STRIPE", "title")).toBe("Use Stripe");
  });
  it("typing is compared in capitals, so any case is accepted", () => {
    expect(readFileSync("src/lib/switch-guard.ts", "utf8")).toContain('(typed ?? "").trim().toUpperCase() !== want');
  });
  it("the Terms headings already show in Title Case on the page", () => {
    expect(readFileSync("src/components/site/LegalText.tsx", "utf8")).toContain("titleCase(");
  });
});
