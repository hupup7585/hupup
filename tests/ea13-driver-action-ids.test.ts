import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* New plan EA-13 (approved Dec 3, 2026), migration 0172: a driver button press sent twice is done once (driverActionIdsOn, Off). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { onceOnly, validActionId } from "@/lib/driver-action-ids";

const ON = { driverActionIdsOn: true };
const ID = "3f2c9a1e-1111-4222-8333-444455556666";

describe("EA-13 driver press ids", () => {
  it("Off by default: every press runs", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).driverActionIdsOn).toBe(false);
    let n = 0;
    const fn = async () => ({ ok: true, message: `run ${++n}` });
    await onceOnly({}, ID, 1, 5, "done:delivery", fn);
    await onceOnly({}, ID, 1, 5, "done:delivery", fn);
    expect(n).toBe(2);
  });
  it("On: the same id runs once and repeats the first answer", async () => {
    let n = 0;
    const fn = async () => ({ ok: true, message: `run ${++n}` });
    expect(await onceOnly(ON, ID, 1, 5, "done:delivery", fn)).toEqual({ ok: true, message: "run 1" });
    expect(await onceOnly(ON, ID, 1, 5, "done:delivery", fn)).toEqual({ ok: true, message: "run 1" });
    expect(n).toBe(1);
    expect(await db.select().from(schema.driverActionIds)).toHaveLength(1);
    // the same id for another order or person is refused, nothing runs
    expect((await onceOnly(ON, ID, 2, 5, "done:delivery", fn)).ok).toBe(false);
    expect((await onceOnly(ON, ID, 1, 6, "done:delivery", fn)).ok).toBe(false);
    expect(n).toBe(1);
  });
  it("a press that failed or threw is forgotten, so trying again works", async () => {
    const id = "aaaaaaaa-2222";
    let n = 0;
    expect((await onceOnly(ON, id, 1, 7, "stage", async () => ({ ok: false, message: `no ${++n}` }))).message).toBe("no 1");
    expect((await onceOnly(ON, id, 1, 7, "stage", async () => ({ ok: true, message: `yes ${++n}` }))).message).toBe("yes 2");
    const id2 = "bbbbbbbb-3333";
    await expect(onceOnly(ON, id2, 1, 7, "stage", async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    expect((await onceOnly(ON, id2, 1, 7, "stage", async () => ({ ok: true, message: "after" }))).message).toBe("after");
  });
  it("only plain ids are used; the buttons send one", () => {
    expect(validActionId("abc")).toBe(false);
    expect(validActionId("x".repeat(65))).toBe(false);
    expect(validActionId("1234abcd-ef")).toBe(true);
    expect(validActionId("12345678; drop")).toBe(false);
    const ui = readFileSync("src/app/admin/deliveries/StopActions.tsx", "utf8");
    expect((ui.match(/pressId\(\)/g) ?? []).length).toBeGreaterThanOrEqual(6);
    const act = readFileSync("src/app/admin/deliveries/actions.ts", "utf8");
    expect((act.match(/AI\.onceOnly\(/g) ?? []).length).toBe(5); // + CR-12-7 the return checklist
  });
});
