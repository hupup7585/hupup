import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { parseRenames, renamesFor, screenLabel } from "@/lib/screen-labels";

/* Abraham's list (Dec 3, 2026, 2:52 PM ET), Admin A837: rename screen labels (Quote to Estimate); switch Off = as today. */
describe("A837 screen label renames", () => {
  it("Off by default: nothing renamed", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect(d.screenLabelsOn).toBe(false);
    expect(renamesFor({ ...d, screenLabelRenames: "Quote = Estimate" })).toEqual([]);
  });
  it("whole words, first-letter case kept, longest first, bad lines ignored", () => {
    const r = parseRenames("Quote = Estimate\nQuotes = Estimates\nQuote Requests = Price Requests\nbad line\n<b> = x\nSame = same");
    expect(r.length).toBe(3);
    expect(screenLabel("Saved Quotes", r)).toBe("Saved Estimates");
    expect(screenLabel("Save as Quote", r)).toBe("Save as Estimate");
    expect(screenLabel("Quote Requests", r)).toBe("Price Requests");
    expect(screenLabel("a quote here", r)).toBe("a estimate here");
    expect(screenLabel("Quotation", r)).toBe("Quotation");
    expect(screenLabel("Orders", [])).toBe("Orders");
  });
  it("wired into the Admin menu only through the switch", () => {
    expect(readFileSync("src/app/admin/(app)/layout.tsx", "utf8")).toContain("renamesFor(st)");
    const side = readFileSync("src/components/Sidebar.tsx", "utf8");
    expect(side).toContain("screenLabel((tab && bookNames?.[tab]) || defaultLabel, renames)");
    expect(side).toContain("renames = []");
  });
});
