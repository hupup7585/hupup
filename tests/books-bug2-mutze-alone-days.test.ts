import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { MUTZE_DAYS_APPROVED, mutzeAdjustment, mutzeAloneAdjustment, parseMutzeDaysUse, parseMutzeRule } from "@/lib/mutze-price";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* Bug 2 (Books, parked Dec 2, 2026): the "Mutze Shabbos Alone, Days Charged" box was never used in the price. All
   three possible answers are built behind an Owner choice that starts "off" and is a draft (no price changes) until
   Abraham approves. */
const lines = [{ qty: 1, unitPriceCents: 10_000 }, { qty: 2, unitPriceCents: 5_000 }]; // $200.00 at the one-day price
const p75 = parseMutzeRule("percent:75");
const p100 = parseMutzeRule("percent:100");
const minus20 = parseMutzeRule("minus:2000");

describe("nothing changes today", () => {
  it("starts off and is a draft", () => {
    expect(SETTING_DEFAULTS.mutzeAloneDaysUse).toBe("off");
    expect(MUTZE_DAYS_APPROVED).toBe(false);
  });
  it("with every choice, before approval the price is exactly the Mutze Shabbos price", () => {
    for (const use of ["off", "daysTimesRule", "daysOnly"]) {
      for (const r of [p75, p100, minus20]) {
        expect(mutzeAloneAdjustment(lines, r, { mutzeAloneDaysUse: use, holidayMutzeAloneDays: "2" })).toEqual(mutzeAdjustment(lines, r));
      }
    }
  });
  it("off, even once approved, is today's price", () => {
    expect(mutzeAloneAdjustment(lines, p75, { mutzeAloneDaysUse: "off", holidayMutzeAloneDays: "2" }, true)).toEqual(mutzeAdjustment(lines, p75));
  });
  it("an unknown choice is off", () => {
    expect(parseMutzeDaysUse("bogus")).toBe("off");
    expect(parseMutzeDaysUse(undefined)).toBe("off");
  });
});

describe("the three answers, once approved", () => {
  it("days times the one-day price, then the Mutze Shabbos price: 1.5 days at 75% of $200 = $225", () => {
    const a = mutzeAloneAdjustment(lines, p75, { mutzeAloneDaysUse: "daysTimesRule", holidayMutzeAloneDays: "1.5" }, true)!;
    expect(20_000 - a.discountCents).toBe(22_500);
  });
  it("days times the one-day price, then minus $20 an item: 2 days = $400 - 3 x $20 = $340", () => {
    const a = mutzeAloneAdjustment(lines, minus20, { mutzeAloneDaysUse: "daysTimesRule", holidayMutzeAloneDays: "2" }, true)!;
    expect(20_000 - a.discountCents).toBe(34_000);
  });
  it("days only: 1.5 days of $200 = $300, the percent is not used", () => {
    const a = mutzeAloneAdjustment(lines, p75, { mutzeAloneDaysUse: "daysOnly", holidayMutzeAloneDays: "1.5" }, true)!;
    expect(20_000 - a.discountCents).toBe(30_000);
  });
  it("days only at 1 day: the one-day price, no line", () => {
    expect(mutzeAloneAdjustment(lines, p75, { mutzeAloneDaysUse: "daysOnly", holidayMutzeAloneDays: "1" }, true)).toBeNull();
  });
  it("a days value outside 0.5 to 3 counts as 1", () => {
    const a = mutzeAloneAdjustment(lines, p75, { mutzeAloneDaysUse: "daysTimesRule", holidayMutzeAloneDays: "9" }, true)!;
    expect(20_000 - a.discountCents).toBe(15_000);
  });
});

describe("in Admin", () => {
  it("the Offers page has the choice, saved with the days box, Owner only and in the page's undo", () => {
    const page = readFileSync("src/app/admin/(app)/offers/page.tsx", "utf8");
    expect(page).toContain('name="mutzeAloneDaysUse"');
    expect(page).toContain("Draft: saved here, but no price changes until Abraham approves");
    const actions = readFileSync("src/app/admin/(app)/offers/actions.ts", "utf8");
    expect(actions).toContain("mutzeAloneDaysUse:");
    expect(readFileSync("src/lib/custom-offers.ts", "utf8")).toContain('"mutzeAloneDaysUse"');
  });
  it("the price uses it", () => {
    expect(readFileSync("src/lib/offers.ts", "utf8")).toContain("mutzeAloneAdjustment(ls.filter(isRental), rule, s as never)");
  });
});

describe("BK-01 (Dec 3, 2026): the days box retired", () => {
  it("retired prices exactly as today, even once approved", () => {
    expect(parseMutzeDaysUse("retired")).toBe("retired");
    expect(mutzeAloneAdjustment(lines, p75, { mutzeAloneDaysUse: "retired", holidayMutzeAloneDays: "2" }, true)).toEqual(mutzeAdjustment(lines, p75));
  });
});
