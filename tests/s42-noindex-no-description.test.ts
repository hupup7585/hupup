import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/* Deep check 17:56 S42: pages kept out of Google (noindex) no longer show the site-wide description; no new words. */
describe("noindex pages have no inherited description (S42)", () => {
  // the pay page (src/app/pay/[orderId]) is the main phone session's file (PHONE ONLY list): its line is left to that session
  const NOINDEX = ["src/app/unsubscribe/page.tsx", "src/app/invoice/[id]/page.tsx", "src/app/mockups/layout.tsx", "src/app/not-found.tsx"];
  it("each sets description: null next to its noindex robots line", () => {
    for (const f of NOINDEX) {
      const line = readFileSync(f, "utf8").split("\n").find((l) => l.includes("export const metadata"))!;
      expect(line, f).toMatch(/index: false/);
      expect(line, f).toContain("description: null");
    }
  });
  it("the saved rendered baseline: no description on those pages, the indexed pages keep theirs", () => {
    const b = JSON.parse(readFileSync("docs/handoff/website-baseline.json", "utf8")) as Record<string, { description: string; robots: string }>;
    expect(b["/unsubscribe"].description).toBe("");
    expect(b["/this-page-does-not-exist"].description).toBe("");
    for (const p of ["/", "/privacy", "/terms", "/sms-terms", "/text-alerts", "/paid"]) expect(b[p].description.length, p).toBeGreaterThan(40);
  });
});
