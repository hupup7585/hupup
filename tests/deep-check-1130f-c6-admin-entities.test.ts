import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/* Deep check Nov 30 15:00 C6: the B17 Title Case pass turned "&amp;" into "&Amp;" (not an HTML entity), so two Admin
   titles showed the literal text "Business Hours &Amp; Holidays" and "Catalog Email &Amp; Text". No capitalized
   entity may appear in any page; the order page heading is Title Case. */
const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : /\.tsx?$/.test(f) ? [join(d, f)] : []));

describe("C6: no broken capitalized HTML entities", () => {
  it("no &Amp; &Nbsp; &Quot; ... in src", () => {
    const bad = files("src").filter((f) => /&(Amp|Nbsp|Quot|Apos|Lt|Gt|Rsquo|Lsquo|Ldquo|Rdquo|Middot|Ndash|Mdash|Hellip|Times|Rarr|Larr);/.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
  it("the order page heading is Order Number", () => {
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toMatch(/>Order Number \{\(await import\("@\/lib\/order-number"\)\)\.adminOrderNumber\(o\.id, /);
  });
});
