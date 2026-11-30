import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { writtenShabbos } from "@/lib/written-shabbos";
import { PROMPTS } from "@/lib/ivr/prompts";

/* Deep check Nov 30 15:00 C21: Hotline line names on Admin screens said "Shabbes" (written text says Shabbos; Shabbes
   only in recordings). The names are shown through writtenShabbos; the spoken words stay as recorded. */
describe("C21: written Shabbos on Admin line names", () => {
  it("a Shabbes label reads Shabbos when shown", () => {
    expect(writtenShabbos(PROMPTS.shabbes_cutoff_part1.label)).not.toMatch(/Shabbes/);
    expect(PROMPTS.shabbes_cutoff_part1.text).toMatch(/Shabbes/); // spoken words unchanged
  });
  it.each(["phone/prompts/page.tsx", "phone/library/page.tsx", "phone/prompts/slots/page.tsx", "phone/screens/[id]/page.tsx", "phone/screens/recordings/page.tsx", "phone/menu-order/page.tsx", "calls/page.tsx"])("%s shows names through writtenShabbos", (f) => {
    expect(readFileSync(`src/app/admin/(app)/${f}`, "utf8")).toContain("writtenShabbos(");
  });
});
