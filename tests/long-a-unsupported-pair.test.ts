import { describe, expect, it } from "vitest";
import { townsShown } from "@/lib/decided-alternatives";
import { landingTowns } from "@/lib/seo-landing";

/* Website audit (Dec 3, 2026), new plan P1-13: an area marked not served never shows, also inside a "X and Y" line. */
describe("unsupported towns inside a two-town line", () => {
  const towns = ["Monroe and Harriman", "Woodbury", "Chester"];
  it("nothing marked: the list is exactly as typed (today)", () => {
    expect(townsShown(towns, {})).toEqual(towns);
  });
  it("one half marked: the other half stays", () => {
    expect(townsShown(towns, { siteAreaUnsupported: "Harriman" })).toEqual(["Monroe", "Woodbury", "Chester"]);
  });
  it("both halves or the whole line marked: the line goes", () => {
    expect(townsShown(towns, { siteAreaUnsupported: "Monroe, Harriman" })).toEqual(["Woodbury", "Chester"]);
    expect(townsShown(towns, { siteAreaUnsupported: "Monroe and Harriman" })).toEqual(["Woodbury", "Chester"]);
  });
  it("town pages leave out the marked half too", () => {
    expect(landingTowns({ main: "Kiryas Joel", towns }, ["Harriman"]).map((t) => t.name)).not.toContain("Harriman");
  });
});
