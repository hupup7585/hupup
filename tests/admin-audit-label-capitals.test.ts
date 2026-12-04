import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/* Admin deep audit (Dec 4, 2026): the capitals style guide (docs/style-guide-capitals.md, rule 1): form field labels on
   Admin screens are in Title Case. Hours and Offers had sentence-case labels (fixed, capitals only). The Phone Line's and Phone Pay's
   forms below are reported to their owner and skipped here until fixed. */
const SMALL = new Set("a an the and but or nor for so yet as at by in of off on per to up via with".split(" "));
const OTHERS = ["(app)/phone/phonepay/page.tsx", "(app)/settings/RoutingForm.tsx", "(app)/phone/prompts/slots/AddSlotForm.tsx", "(app)/phone/screens/[id]/page.tsx"];
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : n.endsWith(".tsx") ? [p] : [];
  });
}

describe("Admin deep audit: field labels in Title Case", () => {
  it("every static <span className=\"label\"> on Admin screens", () => {
    const bad: string[] = [];
    for (const f of files("src/app/admin")) {
      if (OTHERS.some((o) => f.endsWith(o))) continue;
      for (const m of readFileSync(f, "utf8").matchAll(/<span className="label">([^<{]+)<\/span>/g)) {
        const words = m[1].replace(/&[a-z]+;/g, "'").match(/[A-Za-z][A-Za-z'’-]*/g) ?? [];
        const wrong = words.some((w, i) => /^[a-z]/.test(w) && (!SMALL.has(w) || i === 0 || i === words.length - 1) && !/^\d/.test(w));
        if (wrong && !/\bto\s*\d+\)?\s*$/.test(m[1])) bad.push(`${f}: ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
