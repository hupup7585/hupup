import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";
import { judgeSpeed, targetSecondsOf } from "@/lib/page-speed";

/* Plan O68 (Dec 3, 2026): the website speed check against a target set in Admin (blank = no target, as today). */
describe("plan O68: website speed check", () => {
  it("no target by default; 1 to 10 seconds or blank in Admin", () => {
    expect(SETTING_DEFAULTS.pageLoadTargetSeconds).toBe("");
    const def = configDef("pageLoadTargetSeconds")!;
    expect(def.mode).toBe("edit");
    expect(validateConfig(def, "2").ok).toBe(true);
    expect(validateConfig(def, "").ok).toBe(true);
    expect(validateConfig(def, "0").ok).toBe(false);
    expect(validateConfig(def, "2.5").ok).toBe(false);
    expect([targetSecondsOf(""), targetSecondsOf("3"), targetSecondsOf("11")]).toEqual([null, 3, null]);
  });
  it("marks pages over the target and pages that do not load; a switched-off page is not judged", () => {
    const r = [{ path: "/", ms: 1500 }, { path: "/rentals", ms: 2500 }, { path: "/faq", ms: null, off: true }, { path: "/terms", ms: null, error: "status 500" }];
    const two = judgeSpeed(r, 2);
    expect(two.lines.map((l) => l.slow)).toEqual([false, true, false, true]);
    expect(two.summary).toBe("2 of 3 pages slower than 2 seconds (or not loading).");
    expect(judgeSpeed(r.slice(0, 2), 3).summary).toBe("All 2 pages load within 3 seconds.");
    expect(judgeSpeed(r.slice(0, 3), null).summary).toBe("2 pages checked; no target set.");
  });
  it("the check is a free script that only reads", () => {
    const s = readFileSync("scripts/page-speed.ts", "utf8");
    expect(s).toContain('devices["iPhone 13"]');
    expect(s).not.toMatch(/method:\s*"POST"|fill\(|click\(/);
  });
});
