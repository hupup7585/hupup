import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Deep check Nov 30, 06:00, A34 (docs part; the Admin session built U26): docs/sms-compliance-policy.md said that after a
 * STOP only "START followed by YES" restores order texts. Since decision U26 (Nov 30, 12:30 AM) START alone does it, at
 * once, and also signs up for promotions (sms-reenroll.ts startKeyword, used by sms-inbound.ts; whole-text tests in
 * sms-enforcement, catalog-join, consent-records). The policy now says what the system does. CLAUDE.md (Abraham's file)
 * and the customer-facing SMS Terms (decision 59) are not changed here.
 */
describe("A34: the compliance policy describes START as built (U26)", () => {
  const doc = readFileSync("docs/sms-compliance-policy.md", "utf8");
  it("no longer says START followed by YES; says START restores order texts right away", () => {
    expect(doc).not.toContain("**START followed by YES**");
    expect(doc).toContain("START restores order and service texts right away");
    expect(doc).toContain("decision U26");
  });
  it("matches the code: the inbound START path calls startKeyword, which records consent with no YES step", () => {
    expect(readFileSync("src/lib/sms-inbound.ts", "utf8")).toMatch(/startKeyword\(/);
    const re = readFileSync("src/lib/sms-reenroll.ts", "utf8");
    expect(re).toContain("texting START signs the number up right away, no YES step");
  });
});
