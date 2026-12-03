import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* O-01 / OT-07 (Hark for Abraham, Dec 2, 2026): one scheduler timing everywhere. The hand-deploy file and the Worker's
   notes say every 5 minutes, the same as each live build; the live build reads the Admin choice (default every 5 minutes). */
import { SCHEDULER_CRONS, SCHEDULER_CRON_DEFAULT, schedulerCronOf } from "@/lib/scheduler-cron";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";

describe("scheduler timing", () => {
  it("default = today's live value (every 5 minutes); unknown values fall back to it", () => {
    expect(SCHEDULER_CRON_DEFAULT).toBe("*/5 * * * *");
    expect(SETTING_DEFAULTS.schedulerCron).toBe(SCHEDULER_CRON_DEFAULT);
    expect(schedulerCronOf("")).toBe(SCHEDULER_CRON_DEFAULT);
    expect(schedulerCronOf("* * * * *")).toBe(SCHEDULER_CRON_DEFAULT);
    expect(schedulerCronOf("0 */3 * * *")).toBe("0 */3 * * *");
  });
  it("the hand-deploy file says the same as the build (never a silent 3-hour schedule)", () => {
    const toml = readFileSync("cloudflare/wrangler.scheduler.toml", "utf8");
    expect(toml.match(/^crons = \["([^"]+)"\]/m)?.[1]).toBe(SCHEDULER_CRON_DEFAULT);
    expect(readFileSync("cloudflare/scheduler-worker.js", "utf8")).toContain("Every 5 minutes");
  });
  it("the live build sets the Admin choice (not a fixed value)", () => {
    const s = readFileSync("scripts/deploy-setup.ts", "utf8");
    expect(s).toContain("schedulerCronOf(");
    expect(s).toContain("JSON.stringify([{ cron }])");
    expect(s).not.toContain('JSON.stringify([{ cron: "*/5 * * * *" }])');
  });
  it("All Settings offers only the two free timings", () => {
    expect(Object.keys(SCHEDULER_CRONS)).toEqual(["*/5 * * * *", "0 */3 * * *"]);
    expect(validateConfig(configDef("schedulerCron")!, "0 */3 * * *").ok).toBe(true);
    expect(validateConfig(configDef("schedulerCron")!, "* * * * *").ok).toBe(false);
  });
});
