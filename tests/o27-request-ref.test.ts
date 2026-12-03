import { describe, expect, it, vi } from "vitest";

/* O27 (Phase 1): Vercel's request id on each recorded problem, only while requestRefOn is on. Off = today. */
const h = vi.hoisted(() => ({ hdr: new Map<string, string>() }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => ({ get: (n: string) => h.hdr.get(n) ?? null }) }));

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { logProblem } from "@/lib/error-log";
import { refFrom, withRef } from "@/lib/request-ref";

describe("O27 request reference", () => {
  it("reads Vercel's id first, then x-request-id", () => {
    expect(refFrom((n) => ({ "x-vercel-id": "iad1::abc", "x-request-id": "r2" })[n])).toBe("iad1::abc");
    expect(refFrom((n) => ({ "x-request-id": "r2" })[n])).toBe("r2");
    expect(refFrom(() => null)).toBeNull();
    expect(withRef("Boom", null)).toBe("Boom");
  });
  it("off by default: the problem is recorded as today", async () => {
    expect(SETTING_DEFAULTS.requestRefOn).toBe(false);
    h.hdr.set("x-vercel-id", "iad1::off");
    await logProblem("test", new Error("First"));
    const rows = await db.select().from(schema.errorLog);
    expect(rows.at(-1)?.message).toBe("First");
  });
  it("on: the problem ends with the reference", async () => {
    await saveSetting("requestRefOn" as never, true as never);
    clearSettingsCache();
    h.hdr.set("x-vercel-id", "iad1::on1");
    await logProblem("test", new Error("Second"));
    const rows = await db.select().from(schema.errorLog);
    expect(rows.at(-1)?.message).toBe("Second [ref iad1::on1]");
  });
});
