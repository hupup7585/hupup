import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Decided items, Admin section (Abraham, Dec 2, 2026): each decision stays as set, On and the default; each listed
 * alternative is a switchable option in Admin, default Off. A47 is tested in tests/names-last-first-alerts.test.ts.
 */
import { SETTING_DEFAULTS } from "@/lib/settings";
import { recordingAlertEmailOn } from "@/lib/recording-flags";

const D = SETTING_DEFAULTS as unknown as Record<string, unknown>;

describe("A11: the recording-change alert", () => {
  it("emailed to the Owner by default (the decision); the alternative, email Off, leaves the Owner's banner only", () => {
    expect(D.recordingAlertEmailOn).toBe(true);
    expect(recordingAlertEmailOn(D)).toBe(true);
    expect(recordingAlertEmailOn({ recordingAlertEmailOn: false })).toBe(false);
    const src = readFileSync("src/lib/recording-flags.ts", "utf8");
    expect(src).toContain("if (touched.length && recordingAlertEmailOn(s)) await emailOwner(touched);");
    // the other alternative (alert only for the Owner) is how it already works: the banner shows to the Owner only
    expect(readFileSync("src/app/admin/(app)/layout.tsx", "utf8")).toContain('staff.role === "owner" && <RecordingFlagsBanner choices />');
  });
});

describe("A47: names in alerts", () => {
  it("last name first by default (the decision); first name first is Off", () => {
    expect(D.alertNamesFirstFirst).toBe(false);
  });
});

describe("A32: cash in full on an automatically cancelled order", () => {
  it("revives it by default (the decision); Ask Before Reviving is Off (behavior tested in tests/audit-m1-m6.test.ts)", () => {
    expect(D.askBeforeRevive).toBe(false);
  });
});
