import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dayInfo } from "@/lib/jewish-calendar";

/* Deep check Nov 30, 11:58 AM ET, B10: written text says "Shabbos" ("Shabbes" only in phone recordings and spoken
   text; Abraham, Nov 30, 12:42 AM; capitals guide). Places that still wrote "Shabbes". */
describe("deep check 11:58 B10: written Shabbos", () => {
  it("the Erev Shabbos label (New booking badge, Holidays table)", () => {
    expect(dayInfo("2027-01-15").closesAtLabel).toMatch(/^Erev Shabbos: closes at /);
  });
  it("the phone's payment-link email goes through writtenShabbos (its grouping says Mutze Shabbes as recorded)", () => {
    const src = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(src).toMatch(/sendEmail\(via\.email, [^\n]*writtenShabbos\(`\$\{details\}\\n\\n\$\{grouped\}`\)/);
  });
  it("Admin explanations and job names", () => {
    expect(readFileSync("src/lib/customer-words.ts", "utf8")).not.toMatch(/Shabbes/);
    expect(readFileSync("src/app/api/cron/frequent/route.ts", "utf8")).not.toMatch(/"[^"\n]*Shabbes[^"\n]*"/);
  });
});
