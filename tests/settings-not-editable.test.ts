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

/* Deep check A-27 (Dec 3, 2026): the box is built from every waiting part, not only the hand-written lines. */
describe("A-27: the Not Editable Yet box lists everything that waits", () => {
  it("built parts (Call log menu names Q54, staff card switches Q53) are no longer listed", () => {
    expect(NOT_EDITABLE_YET.map((n) => n.area)).toEqual(["Website"]);
  });
  it("adds every waiting switch, locked not-in-use or retired setting, added fee and business number", async () => {
    const { notEditableList } = await import("@/lib/settings-not-editable");
    const fee = JSON.stringify([{ id: "f1", name: "Late pickup", on: true, amountCents: 2500, when: "every_order", start: "", end: "", taxed: true, onPhone: false }]);
    const lines = await notEditableList({ addedFees: fee });
    const text = JSON.stringify(lines);
    expect(text).toContain("Phone booking window from Admin");
    expect(text).toContain("Order number prefix");
    expect(text).toContain("HELP reply words (not in use)");
    expect(text).toContain("Old Mutze Shabbos delivery minutes (retired)");
    expect(text).toContain('Added fee \\"Late pickup\\"');
    expect(text).toContain("The hotline number.");
    for (const n of lines) expect(n.what.endsWith(".") || n.what.endsWith(")"), n.what).toBe(true);
  });
  it("holidayMutzeDeliveryAfterMin is retired: locked, so the Owner never edits a setting that does nothing", async () => {
    const { configDef } = await import("@/lib/config-registry");
    expect(configDef("holidayMutzeDeliveryAfterMin")).toMatchObject({ mode: "locked" });
    expect(configDef("holidayMutzeDeliveryAfterMin")?.locked).toMatch(/^Retired/);
  });
});
