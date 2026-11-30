import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check Nov 30, 2026 17:58 D9 (capitals guide rule 3: no ALL-CAPS text): the balance sheet's section rows
   (print page, Excel / CSV) said "ASSETS", "LIABILITIES", "EQUITY", and a voided invoice or bill got the note
   "VOID: ..." (shown on the Admin invoice page). Capitals only: "Assets", "Liabilities", "Equity", "Void: ...". The
   style-guide test scans .tsx files only and runs of two capital words, so it missed these .ts strings. */
const read = (p: string) => readFileSync(p, "utf8");
describe("D9 Bookkeeping output has no ALL-CAPS words", () => {
  it("balance sheet section rows", () => {
    const src = read("src/lib/books-reports.ts");
    for (const w of ["ASSETS", "LIABILITIES", "EQUITY"]) expect(src).not.toContain(`["${w}", null]`);
    for (const w of ["Assets", "Liabilities", "Equity"]) expect(src).toContain(`["${w}", null]`);
  });
  it("void notes", () => {
    for (const p of ["src/app/admin/(app)/bookkeeping/actions.ts", "src/lib/invoice-send.ts"]) {
      const code = read(p).split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
      expect(code, p).not.toMatch(/VOID: /);
    }
  });
});
