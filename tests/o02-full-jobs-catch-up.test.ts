import { beforeEach, describe, expect, it, vi } from "vitest";

/* O-02 (Hark for Abraham, Dec 2, 2026): a whole 3-hour batch is no longer skipped when the 5-minute window is missed.
   The next full run time is kept in the free storage file; a missed window runs at the next 5-minute call, never twice
   in one period; without the file the window decides as before. */
const store = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/r2", () => ({
  r2Ready: () => true,
  r2Put: async (k: string, b: Uint8Array) => void store.set(k, new TextDecoder().decode(b)),
  r2Get: async (k: string) => (store.has(k) ? new Response(store.get(k)) : new Response("", { status: 404 })),
  r2Delete: async (k: string) => void store.delete(k),
}));

import { dueNow, fullHoursOf, fullJobsDue, markFullJobsDone, nextFullRun } from "@/lib/cron-schedule";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";

const at = (iso: string) => new Date(iso);
beforeEach(() => store.clear());

describe("full jobs: catch-up", () => {
  it("no stored time yet: the window decides (today)", async () => {
    expect(await fullJobsDue(at("2026-12-03T03:02:00Z"))).toBe(true);
    expect(await fullJobsDue(at("2026-12-03T03:07:00Z"))).toBe(false);
    expect(dueNow(at("2026-12-03T04:01:00Z"))).toBe(false);
  });
  it("the 03:00 call failed: the 03:05 (or any later) call runs the batch", async () => {
    await markFullJobsDone(at("2026-12-03T00:01:00Z"), 3);
    expect(await fullJobsDue(at("2026-12-03T02:55:00Z"))).toBe(false);
    // 03:00-03:04 call lost; the next call at 03:05 is outside the old window but still runs
    expect(await fullJobsDue(at("2026-12-03T03:05:00Z"))).toBe(true);
    expect(await fullJobsDue(at("2026-12-03T05:40:00Z"))).toBe(true);
  });
  it("never twice in one period: after a catch-up at 03:05 the next is 06:00", async () => {
    await markFullJobsDone(at("2026-12-03T03:05:00Z"), 3);
    expect(await fullJobsDue(at("2026-12-03T03:10:00Z"))).toBe(false);
    expect(await fullJobsDue(at("2026-12-03T05:59:00Z"))).toBe(false);
    expect(await fullJobsDue(at("2026-12-03T06:00:00Z"))).toBe(true);
  });
  it("the period follows the Admin choice; 3 hours by default", () => {
    expect(SETTING_DEFAULTS.fullJobsEveryHours).toBe("3");
    expect(fullHoursOf("")).toBe(3);
    expect(fullHoursOf("5")).toBe(3);
    expect(nextFullRun(at("2026-12-03T03:05:00Z"), 3).toISOString()).toBe("2026-12-03T06:00:00.000Z");
    expect(nextFullRun(at("2026-12-03T03:05:00Z"), 6).toISOString()).toBe("2026-12-03T06:00:00.000Z");
    expect(nextFullRun(at("2026-12-03T23:30:00Z"), 24).toISOString()).toBe("2026-12-04T00:00:00.000Z");
    expect(nextFullRun(at("2026-12-03T06:00:00Z"), 1).toISOString()).toBe("2026-12-03T07:00:00.000Z");
  });
  it("the route uses the catch-up check and writes the next time only after the batch", () => {
    const r = readFileSync("src/app/api/cron/frequent/route.ts", "utf8");
    expect(r).toContain("if (!(await fullJobsDue()) &&");
    expect(r.indexOf("markFullJobsDone(")).toBeGreaterThan(r.indexOf('runJob("JOIN invitations'));
  });
});
