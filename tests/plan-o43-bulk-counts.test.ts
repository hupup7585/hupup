import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* Plan O43 (Dec 3, 2026): before a bulk send, staff see who is signed up, who can get it, who is at the yearly limit
 * (the Admin setting, the same number the send uses) and who stopped all texts, plus segments and cost. */
describe("plan O43: counts before a bulk send", () => {
  const page = readFileSync("src/app/admin/(app)/campaigns/page.tsx", "utf8");
  it("shows the stopped count and the yearly limit from the setting", () => {
    expect(page).toContain("data-promo-stopped");
    expect(page).toContain('s.status === "Stopped all texts"');
    expect(page).toContain("promosPerYear()");
    expect(page).toContain("Reached {yearCap} this year");
  });
  it("the composer shows segments and the cost for the eligible count", () => {
    const c = readFileSync("src/app/admin/(app)/campaigns/CampaignComposer.tsx", "utf8");
    expect(c).toContain("promoCostEstimate(finalText, pictures.length, eligibleCount)");
    expect(c).toContain("seg.segments");
  });
});
