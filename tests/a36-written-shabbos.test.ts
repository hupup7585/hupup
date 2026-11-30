import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Deep check Nov 30, 06:00, A36 (Admin column, after Z15): two written places still said "Shabbes": the call-journey
 * step "Mutze Shabbes, delivery at ..." (Admin's call journey) and the offer note "Friday and Mutze Shabbes: one and a
 * half days" (saved on the order, shown on the order, receipt and invoice). Both are written now as "Shabbos" (Abraham,
 * Nov 30, 12:42 AM). Orders saved before keep their old note and still count as Friday plus Mutze Shabbos. The phone's
 * spoken box 149 keeps "Shabbes" (tests/nov18-booking.test.ts, a simulated call, checks both).
 */
import { FRI_MUTZE_OLD_NOTE, OFFER_NOTES, isFriMutzeNote } from "@/lib/offers";
import { extraLineLabel, isHalfDayExtra } from "@/lib/second-day";
import { PROMPTS } from "@/lib/ivr/prompts";

describe("A36: written Shabbos, old orders still recognised", () => {
  it("the offer note is written Shabbos; an order saved with the old note still counts", () => {
    expect(OFFER_NOTES.friMutze).toBe("Friday and Mutze Shabbos: one and a half days");
    expect(isFriMutzeNote(OFFER_NOTES.friMutze)).toBe(true);
    expect(isFriMutzeNote(FRI_MUTZE_OLD_NOTE)).toBe(true);
    expect(isFriMutzeNote("Thursday to Sunday: 1.5 times the rental")).toBe(false);
    expect(isHalfDayExtra(OFFER_NOTES.friMutze)).toBe(true);
    expect(isHalfDayExtra(FRI_MUTZE_OLD_NOTE)).toBe(true);
    expect(extraLineLabel(FRI_MUTZE_OLD_NOTE)).toBe(extraLineLabel(OFFER_NOTES.friMutze));
  });

  it("the call-journey line is written Shabbos; the phone's spoken words keep Shabbes", () => {
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(flow).toContain("Mutze Shabbos, delivery at ${time}, pickup Sunday");
    expect(flow).not.toContain("Mutze Shabbes, delivery at");
    expect(readFileSync("src/lib/offers.ts", "utf8")).toContain("const bookedAsFriMutze = isFriMutzeNote(o.offerNote) &&");
    expect((PROMPTS as Record<string, { text: string }>).fri_mutze_price.text).toContain("For Friday and Mutze Shabbes");
  });
});
