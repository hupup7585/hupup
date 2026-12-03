import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { REPAIRED, datedTooEarly } from "../scripts/migration-order-guard";

/* Main, Dec 3, 2026: a migration dated before one already applied is skipped by the migrator (Other's 0124/0125 on
   production). The deploy now stops before migrating instead; 0156 repairs the two that were skipped. */
const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")).entries as { tag: string; when: number; idx: number }[];

describe("migration order guard", () => {
  it("names a new migration dated before the last applied one, and ignores repaired ones", () => {
    const j = [{ tag: "0133_x", when: 10 }, { tag: "0124_lookup_indexes", when: 5 }, { tag: "0140_late", when: 8 }, { tag: "0141_ok", when: 20 }];
    expect(datedTooEarly(j, new Set(["0133_x"]), 10).map((e) => e.tag)).toEqual(["0140_late"]);
    expect(datedTooEarly(j, new Set(), null)).toEqual([]);
  });

  it("0156 repairs 0124 and 0125 with the same statements, all IF NOT EXISTS, dated after every other migration", () => {
    const repair = readFileSync("drizzle/0156_repair_skipped_0124_0125.sql", "utf8");
    for (const t of ["0124_lookup_indexes", "0125_error_log"]) {
      expect(REPAIRED.has(t)).toBe(true);
      for (const line of readFileSync(`drizzle/${t}.sql`, "utf8").split("\n").filter((l) => /^CREATE/.test(l))) {
        expect(repair).toContain(line);
        expect(line).toMatch(/IF NOT EXISTS/);
      }
    }
    const r = journal.find((e) => e.tag === "0156_repair_skipped_0124_0125")!;
    expect(r.when).toBeGreaterThan(Math.max(...journal.filter((e) => e.idx < 156).map((e) => e.when)));
  });

  it("the deploy runs the guard before the migrator", () => {
    const src = readFileSync("scripts/migrate.ts", "utf8");
    expect(src.indexOf("await stopIfDatedTooEarly(pool)")).toBeGreaterThan(0);
    expect(src.indexOf("await stopIfDatedTooEarly(pool)")).toBeLessThan(src.indexOf("await migrate(drizzle(pool)"));
  });
});
