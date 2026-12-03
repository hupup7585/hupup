import { describe, expect, it } from "vitest";
import { layersToAdminRules, mergeCopied, uncopiedLayers } from "@/lib/option-layers-convert";

const words = (k: string) => k === "siteFormDownLineOwn";
const types: Record<string, string> = { siteReviewsOn: "bool", siteTextsPerDayMax: "int", siteFormDownLineOwn: "text", websiteHoldMinutes: "int" };
const typeOf = (k: string) => types[k];

describe("website option rules copied onto Admin's one list (nothing deleted)", () => {
  it("no website rules = nothing to copy", () => {
    expect(layersToAdminRules({}, words, typeOf)).toEqual({ rules: [], changeRoles: {}, keptOff: [], notCopied: [] });
  });

  it("keeps where and when, and reverses the order (first match wins becomes lower one wins)", () => {
    const r = layersToAdminRules(
      {
        siteReviewsOn: {
          rules: [
            { when: { channels: ["website"], from: "2026-12-10", to: "2027-01-02", days: [0, 4], shabbos: "never", categories: [3] }, value: "on", note: "Chanukah" },
            { when: {}, value: false },
          ],
        },
      },
      words,
      typeOf,
    );
    expect(r.rules.map((x) => x.id)).toEqual(["web-siteReviewsOn-2", "web-siteReviewsOn-1"]);
    const first = r.rules[1];
    expect(first).toMatchObject({ key: "siteReviewsOn", value: true, on: true, channels: ["website"], from: "2026-12-10", to: "2027-01-02", weekdays: [0, 4], shabbos: "never", categoryIds: [3] });
    expect(first.note).toBe("Chanukah (copied from the website rules)");
    expect(r.rules[0]).toMatchObject({ value: false, on: true, shabbos: "any" });
    expect(r.keptOff).toEqual([]);
  });

  it("a daily time window goes into the rule's hours", () => {
    const r = layersToAdminRules({ siteTextsPerDayMax: { rules: [{ when: { start: "20:00", end: "06:00" }, value: 2 }] } }, words, typeOf);
    expect(r.rules[0]).toMatchObject({ on: true, value: "2", hours: { from: "20:00", to: "06:00" } });
  });

  it("a half time window or customer words are copied Off, with a note", () => {
    const r = layersToAdminRules(
      {
        siteTextsPerDayMax: { rules: [{ when: { start: "20:00" }, value: 2 }] },
        siteFormDownLineOwn: { rules: [{ when: { channels: ["website"] }, value: "Please call us." }] },
      },
      words,
      typeOf,
    );
    expect(r.rules.every((x) => x.on === false)).toBe(true);
    expect(r.rules[0]).toMatchObject({ value: "2" });
    expect(r.rules[0].note).toMatch(/needs both a start and an end/);
    expect(r.rules[1].note).toMatch(/customer words/);
    expect(r.keptOff).toEqual(["siteTextsPerDayMax #1", "siteFormDownLineOwn #1"]);
  });

  it("who may change it: Owner only saves nothing; money settings and customer words stay the Owner's", () => {
    const r = layersToAdminRules(
      {
        siteReviewsOn: { editRoles: ["owner", "secretary"] },
        siteTextsPerDayMax: { editRoles: ["owner"] },
        websiteHoldMinutes: { editRoles: ["owner", "secretary", "delivery"] },
        siteFormDownLineOwn: { editRoles: ["owner", "secretary"] },
      },
      words,
      typeOf,
    );
    expect(r.changeRoles).toEqual({ siteReviewsOn: ["secretary"] });
  });

  it("copying twice adds nothing new and leaves Admin's own rules as they are", () => {
    const { rules } = layersToAdminRules({ siteReviewsOn: { rules: [{ when: {}, value: "off" }] } }, words, typeOf);
    const admin = [{ id: "a1", key: "x", value: true, on: true }];
    const once = mergeCopied(admin, rules);
    expect(once).toHaveLength(2);
    expect(mergeCopied(once as { id: string }[], rules)).toEqual(once);
    expect(once[0]).toBe(admin[0]);
  });
  it("rules Admin's list cannot take (customer words) are not copied, only listed", () => {
    const r = layersToAdminRules({ siteFormDownLineOwn: { rules: [{ when: {}, value: "x" }] }, siteReviewsOn: { rules: [{ when: {}, value: "on" }] } }, words, typeOf, (k) => !words(k));
    expect(r.rules.map((x) => x.key)).toEqual(["siteReviewsOn"]);
    expect(r.notCopied).toEqual(["siteFormDownLineOwn #1"]);
  });

  it("the website keeps applying only the rules not yet copied", () => {
    const layers = { siteReviewsOn: { rules: [{ when: {}, value: "on" }, { when: {}, value: "off" }] }, siteTextsPerDayMax: { rules: [{ when: {}, value: 1 }] } };
    expect(uncopiedLayers(layers, new Set())).toEqual(layers);
    expect(uncopiedLayers(layers, new Set(["web-siteReviewsOn-1", "web-siteReviewsOn-2"]))).toEqual({ siteTextsPerDayMax: layers.siteTextsPerDayMax });
  });
});
