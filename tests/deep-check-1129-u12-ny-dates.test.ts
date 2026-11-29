import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check Nov 29, 2026 05:58 U12 (M36 / S40 rest): the website footer year, the Settings > Wording sample invoice date
   and the stored photo / message file names use the New York day (the server clock is UTC: Dec 31 at 8 PM showed the
   next year). */
describe("U12: New York days", () => {
  it("no server-clock (UTC) year or day left in these places", () => {
    expect(readFileSync("src/components/site/SiteFooterView.tsx", "utf8")).not.toContain("new Date().getFullYear()");
    for (const f of ["src/lib/delivery-photos.ts", "src/lib/message-files.ts", "src/app/admin/(app)/owner-settings/words/page.tsx"]) {
      expect(readFileSync(f, "utf8"), f).not.toContain("new Date().toISOString().slice(0, 10)");
    }
  });
});
