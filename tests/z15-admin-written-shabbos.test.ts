import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/*
 * Deep check Nov 30, 03:00, Z15 (Admin labels; Admin column): Abraham, Nov 30, 2026, 12:42 AM ET: "'Shabbes' is only for
 * recordings". Every word written on an Admin screen says "Shabbos": the paid-after-cut-off tag, Offers, Hours, Calendar
 * settings, New booking, All settings labels and explanations, the Settings tiles, the week headings. Comments, code
 * names (payShabbesNotice) and the phone's spoken lines (src/lib/ivr) are not written words and stay.
 */
const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : /\.tsx?$/.test(f) ? [join(d, f)] : []));
const ADMIN = [...files("src/app/admin"), "src/lib/config-explanations.ts", "src/lib/config-registry.ts", "src/lib/settings-tiles.ts", "src/lib/week-heading.ts", "src/lib/staff-mutze.ts", "src/lib/paid-after-cutoff.ts", "src/lib/setting-rules.ts"]; // Admin bug 5 (Dec 1, 2026): the settings error messages too
const withoutComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("Z15, Admin: written words say Shabbos", () => {
  it("no written 'Shabbes' is left on the Admin screens, labels or explanations", () => {
    const left = ADMIN.flatMap((f) =>
      withoutComments(readFileSync(f, "utf8"))
        .split("\n")
        .filter((l) => /(?<![A-Za-z_])Shabbes(?![A-Za-z_])/.test(l) && !l.includes("שבת")) // a match on the calendar's own day names is data
        .map((l) => `${f}: ${l.trim().slice(0, 120)}`),
    );
    expect(left).toEqual([]);
  });

  it("the paid-after-cut-off tag and the staff Mutze label say Shabbos; the phone's spoken lines keep Shabbes", async () => {
    const { PAID_AFTER_CUTOFF_TAG } = await import("@/lib/paid-after-cutoff");
    expect(PAID_AFTER_CUTOFF_TAG).toBe("Paid after Shabbos cut-off – Owner review"); // the approved text: an en dash (U+2013)
    expect(readFileSync("src/lib/staff-mutze.ts", "utf8")).toContain("deliveryLabel: `Mutze Shabbos, delivery from");
    expect(readFileSync("src/app/admin/(app)/pos/actions.ts", "utf8")).toContain('deliveryLabel.replace("Mutze Shabbos, d", "D")');
    expect(readFileSync("src/lib/ivr/prompts.ts", "utf8")).toContain("We will deliver your rental on Mutze Shabbes");
  });

  it("All settings finds the same settings with either spelling", () => {
    const page = readFileSync("src/app/admin/(app)/config/page.tsx", "utf8");
    expect(page).toContain('replace(/shabbes/g, "shabbos")');
    const spell = (t: string) => t.toLowerCase().replace(/shabbes/g, "shabbos");
    expect(spell("Payment link: notice on Shabbos").includes(spell("shabbes"))).toBe(true);
  });
});

describe("Admin bug 5 (Dec 1, 2026): Admin settings messages and job results say Shabbos", () => {
  it("the Calendar / All settings error messages are written Shabbos", async () => {
    const { checkCalendarValues } = await import("@/lib/setting-rules");
    expect(checkCalendarValues({ calendarEnabled: "no" })).toBe("Shabbos and Yom Tov closures are protected and cannot be switched off.");
    expect(checkCalendarValues({ reopenAfter: "5" })).toMatch(/^Reopen after Shabbos and Yom Tov:/);
    expect(checkCalendarValues({ shabbesSaveMinutes: "999" })).toBe("Saved cart: whole minutes after Shabbos or Yom Tov ends, from 0 to 600.");
    expect(readFileSync("src/lib/inbox.ts", "utf8")).toContain('waiting: "Shabbos or Yom Tov"');
  });
});
