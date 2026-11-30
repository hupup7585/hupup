import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/* Deep check Nov 30 06:00 A28: the /text-alerts honeypot was only moved off-screen, so a browser's address autofill
   (the phone box is tel-national) could fill "company" and the sign-up was silently dropped. Hidden like the catalog form. */
describe("A28: the sign-up honeypot is display:none", () => {
  it("/text-alerts", () => {
    const src = readFileSync("src/app/text-alerts/SignUpForm.tsx", "utf8");
    const line = src.split("\n").find((l) => l.includes('name="company"'))!;
    expect(line).toMatch(/className="hidden"/);
  });
  it("homepage Stay Informed", () => {
    const src = readFileSync("src/components/site/StayInformed.tsx", "utf8");
    const line = src.split("\n").find((l) => l.includes('name="company"'))!;
    expect(line).toMatch(/className="hidden"/);
  });
});
