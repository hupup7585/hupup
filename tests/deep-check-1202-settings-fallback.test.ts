import { describe, expect, it, vi } from "vitest";

/* Deep check Dec 2, 2026, item 5 (H): when the settings could not be read, every Admin setting silently went back to
   its starting value (ring lists, holds, switches) for that step. Now the last values read are used, and the Owner gets
   one alert an hour. In-memory database; the read made to fail. */
const h = vi.hoisted(() => ({ fail: false, alerts: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  const select = m.db.select.bind(m.db);
  const db = new Proxy(m.db, {
    get(t, k) {
      if (k === "select") return (...a: unknown[]) => {
        if (h.fail) throw new Error("connection lost");
        return (select as (...x: unknown[]) => unknown)(...a);
      };
      return Reflect.get(t, k);
    },
  });
  return { db, schema: m.schema };
});
vi.mock("@/lib/ops-alerts", () => ({ alertOwner: async (subject: string) => void h.alerts.push(subject) }));

import { _resetSettingsFallbackForTests, getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";

const tick = () => new Promise((r) => setTimeout(r, 20));

describe("deep check Dec 2 item 5: settings read fails", () => {
  it("never read before: the starting values and one alert", async () => {
    _resetSettingsFallbackForTests();
    h.fail = true;
    expect((await getSettings()).phoneErrorAction).toBe(SETTING_DEFAULTS.phoneErrorAction);
    await tick();
    expect(h.alerts).toEqual(["Settings could not be read"]);
    h.fail = false;
  });
  it("read well once, then a failure: the values read before, not the starting ones; one alert an hour", async () => {
    _resetSettingsFallbackForTests();
    h.alerts.length = 0;
    await saveSetting("phoneErrorAction", "voicemail");
    expect((await getSettings()).phoneErrorAction).toBe("voicemail");
    h.fail = true;
    expect((await getSettings()).phoneErrorAction).toBe("voicemail");
    expect((await getSettings()).phoneErrorAction).toBe("voicemail");
    await tick();
    expect(h.alerts).toHaveLength(1);
    h.fail = false;
    await saveSetting("phoneErrorAction", "hangup");
  });
});
