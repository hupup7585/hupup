import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check Nov 29, 2026 05:58 U32: `npm run db:generate` must not run drizzle-kit generate (the snapshots stop at 0023,
   so it writes 50 CREATE TABLE without IF NOT EXISTS and the next live build fails at the migrate step). */
describe("U32: no generated migrations", () => {
  it("the script refuses", () => {
    const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts as Record<string, string>;
    expect(scripts["db:generate"]).not.toContain("drizzle-kit generate");
    expect(scripts["db:generate"]).toContain("exit 1");
  });
});
