import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* CR-B33 / CR-B148: the Automations list (automationListOn, Off). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { automations } from "@/lib/automations";
import { JOB_LIST } from "@/lib/job-settings";

describe("automations list", () => {
  it("Off by default; Owner only", () => {
    expect(SETTING_DEFAULTS.automationListOn).toBe(false);
    expect(readFileSync("src/app/admin/(app)/automations/page.tsx", "utf8")).toContain('requireOwner("/admin/automations")');
  });
  it("every job, with runs, failures, extra tries, last error and on/off", async () => {
    const now = new Date();
    await db.insert(schema.jobRuns).values([
      { name: "Held texts (every 3 hours)", startedAt: new Date(now.getTime() - 3600_000), ok: true, attempts: 1 },
      { name: "Held texts (every 3 hours)", startedAt: new Date(now.getTime() - 7200_000), ok: false, attempts: 3, error: "Twilio 500" },
    ] as never);
    const list = await automations({ jobsOff: ["Held promotional texts"], jobFailureEmails: "" }, now);
    expect(list.length).toBe(JOB_LIST.length);
    expect(list.find((a) => a.name === "Held texts")).toMatchObject({ on: true, runs: 2, failures: 1, retries: 2, lastOk: true, lastError: "Twilio 500", tellOnFailure: "the Owner's email" });
    expect(list.find((a) => a.name === "Held promotional texts")?.on).toBe(false);
  });
});
