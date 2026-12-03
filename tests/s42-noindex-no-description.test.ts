import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/* Deep check 17:56 S42: pages kept out of Google (noindex) no longer show the site-wide description; no new words. */
describe("noindex pages have no inherited description (S42)", () => {
  // deep check 08:58 D25: the pay page too
  const NOINDEX = ["src/app/pay/[orderId]/page.tsx", "src/app/unsubscribe/page.tsx", "src/app/invoice/[id]/page.tsx", "src/app/admin/mockups/layout.tsx", "src/app/not-found.tsx"];
  it("each sets description: null next to its noindex robots line", () => {
    for (const f of NOINDEX) {
      // WB-43 / WB-44: three of them take their details from Admin (src/lib/page-meta.ts), today's by default
      if (readFileSync(f, "utf8").includes('pageMeta("')) continue;
      const line = readFileSync(f, "utf8").split("\n").find((l) => l.includes("export const metadata"))!;
      expect(line, f).toMatch(/index: false/);
      expect(line, f).toContain("description: null");
    }
  });
  it("WB-44: the Admin-made pages default to no description and stay noindex", async () => {
    const { pageMeta } = await import("@/lib/page-meta");
    for (const p of ["unsubscribe", "pay", "invoice"] as const) {
      const m = await pageMeta(p);
      expect(m.description, p).toBeNull();
      expect(JSON.stringify(m.robots), p).toContain('"index":false');
    }
  });
  it("the saved rendered baseline: no description on those pages, the indexed pages keep theirs", () => {
    const b = JSON.parse(readFileSync("docs/handoff/website-baseline.json", "utf8")) as Record<string, { description: string; robots: string }>;
    expect(b["/unsubscribe"].description).toBe("");
    expect(b["/this-page-does-not-exist"].description).toBe("");
    for (const p of ["/", "/privacy", "/terms", "/sms-terms", "/text-alerts", "/paid"]) expect(b[p].description.length, p).toBeGreaterThan(40);
  });
});
