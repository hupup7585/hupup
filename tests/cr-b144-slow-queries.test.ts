import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* CR-B144: slow-query watch on System Status (slowQueryWatchOn, Off). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { SETTING_DEFAULTS } from "@/lib/settings";
import { slowMsOf, slowQueries } from "@/lib/slow-queries";

describe("slow-query watch", () => {
  it("Off by default; 500 ms to start", () => {
    expect(SETTING_DEFAULTS.slowQueryWatchOn).toBe(false);
    expect(slowMsOf(SETTING_DEFAULTS.slowQueryMs)).toBe(500);
    expect(slowMsOf("x")).toBe(500);
    expect(slowMsOf("1200")).toBe(1200);
    expect(readFileSync("src/app/admin/(app)/status/page.tsx", "utf8")).toContain("st.slowQueryWatchOn !== true");
  });
  it("without the statistics it answers null (the page says how to turn them on), never an error", async () => {
    expect(await slowQueries(500)).toBeNull();
  });
});
