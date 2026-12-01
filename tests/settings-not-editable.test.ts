import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* Settings plan, step 9: the Settings page lists, in plain English, every part not editable from Settings yet. */
import { NOT_EDITABLE_YET } from "@/lib/settings-not-editable";

describe("Settings: Not Editable Yet", () => {
  it("lists the parts still fixed in the code, each with what is fixed", () => {
    expect(NOT_EDITABLE_YET.length).toBeGreaterThanOrEqual(1); // lines go away as each part is built (3 left on Dec 1, 2026: Call log, Staff switches, Website)
    for (const n of NOT_EDITABLE_YET) {
      expect(n.area.length).toBeGreaterThan(2);
      expect(n.what.endsWith(".") || n.what.endsWith(")")).toBe(true);
    }
    // parts already built are not listed as missing
    const all = JSON.stringify(NOT_EDITABLE_YET);
    for (const built of ["Order status names", "Delivery texts to customers", "Bookkeeping tab", "Search words"]) expect(all).not.toContain(built);
  });
  it("is shown on the Settings page", () => {
    const page = readFileSync("src/app/admin/(app)/owner-settings/page.tsx", "utf8");
    expect(page).toContain("data-not-editable-yet");
    expect(page).toContain("Not Editable Yet");
  });
});
