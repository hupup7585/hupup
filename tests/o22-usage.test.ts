import { describe, expect, it, vi } from "vitest";

/* O22 (Phase 1): database size and largest tables in System Status. Off = today. Read only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { largestTables, usageLine, DB_PLAN_BYTES } from "@/lib/usage-display";

describe("O22 usage display", () => {
  it("off by default", () => {
    expect(SETTING_DEFAULTS.usageDisplayOn).toBe(false);
    expect(configDef("usageDisplayOn")).toMatchObject({ type: "bool" });
  });
  it("lists the largest public tables, largest first", async () => {
    const t = await largestTables(5);
    expect(t.length).toBe(5);
    expect(t[0].bytes).toBeGreaterThanOrEqual(t[4].bytes);
    expect(t.every((x) => typeof x.table === "string" && x.rows >= 0)).toBe(true);
  });
  it("the percentage and the 70% warning", () => {
    expect(usageLine(DB_PLAN_BYTES / 2)).toMatchObject({ pct: 50, warn: false });
    expect(usageLine(DB_PLAN_BYTES * 0.75)).toMatchObject({ pct: 75, warn: true });
  });
});
