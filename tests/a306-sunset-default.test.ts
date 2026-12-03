import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as S from "@/lib/sunset-default";

/* Abraham's list (Dec 3, 2026, 2:52 PM ET), Admin A306: default time at sunset (sunsetDefaultOn Off = today). */
describe("A306 sunset default", () => {
  it("Off by default: no Arrive By default", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect(d.sunsetDefaultOn).toBe(false);
    expect(d.sunsetLeadMinutes).toBe("0");
    expect(S.sunsetArriveBy("2026-12-06", d)).toBeNull();
  });
  it("sunset in Monroe is about 4:30 PM in December and about 8:30 PM in June (New York time)", () => {
    const dec = S.sunsetMinutes("2026-12-06", {})!;
    expect(dec).toBeGreaterThan(16 * 60 + 15);
    expect(dec).toBeLessThan(16 * 60 + 45);
    const jun = S.sunsetMinutes("2027-06-21", {})!;
    expect(jun).toBeGreaterThan(20 * 60 + 15);
    expect(jun).toBeLessThan(20 * 60 + 45);
    expect(S.sunsetText("2026-12-06", {})).toMatch(/^4:\d\d PM$/);
    expect(S.sunsetMinutes("bad", {})).toBeNull();
  });
  it("lead time moves Arrive By earlier, kept within 0 to 240 minutes", () => {
    const base = S.sunsetMinutes("2026-12-06", {})!;
    const on = { sunsetDefaultOn: true, sunsetLeadMinutes: 30 };
    const want = base - 30;
    expect(S.sunsetArriveBy("2026-12-06", on)).toBe(`${((Math.floor(want / 60) + 11) % 12) + 1}:${String(want % 60).padStart(2, "0")} PM`);
    expect(S.sunsetArriveBy("2026-12-06", { sunsetDefaultOn: true, sunsetLeadMinutes: -50 })).toBe(S.sunsetText("2026-12-06", {}));
  });
  it("wired only into Event Details, and only fills an empty Arrive By", () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain('f === "windowTo" && !d[f] && sunsetArrive ? sunsetArrive');
    expect(page).toContain("data-sunset-line");
  });
});
