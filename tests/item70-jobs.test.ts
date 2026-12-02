import { describe, expect, it, vi } from "vitest";

/* Item 70 (new plan, Abraham, Dec 2, 2026): System status > Jobs. Each job On/Off (money and booking jobs locked on), the
   backup day, the 30 days, who is emailed on failure. With nothing changed every job runs as today (R5). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));
const mails = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (to: string) => { mails.push(to); return { sent: true }; } }));

import { runJob } from "@/lib/jobs";
import { backupDay, isJobOff, jobFailureEmails, voicemailKeepDays } from "@/lib/job-settings";
import { saveJobSettingsAction, undoJobSettingsAction } from "@/app/admin/(app)/status/job-actions";

const base = { off: [] as string[], backupWeekday: "Sunday", voicemailKeepDays: "30", emails: "" };

describe("Item 70: jobs", () => {
  it("starts as today", () => {
    expect(backupDay({})).toBe("Sunday");
    expect(voicemailKeepDays({})).toBe(30);
    expect(jobFailureEmails({}, "owner@example.com")).toEqual(["owner@example.com"]);
    expect(isJobOff("Scheduled emails (every 3 hours)", {})).toBe(false);
  });

  it("a job turned off does not run; a locked job can't be turned off", async () => {
    expect((await saveJobSettingsAction({ ...base, off: ["Release ended holds"] })).ok).toBe(false);
    expect((await saveJobSettingsAction({ ...base, off: ["Scheduled emails"] })).ok).toBe(true);
    let ran = 0;
    await runJob("Scheduled emails (every 3 hours)", async () => ++ran);
    expect(ran).toBe(0);
    await runJob("Release ended holds (every 3 hours)", async () => ++ran);
    expect(ran).toBe(1);
    expect((await undoJobSettingsAction()).ok).toBe(true);
    await runJob("Scheduled emails (every 3 hours)", async () => ++ran);
    expect(ran).toBe(2);
  });

  it("checks the backup day, days and emails; failure emails go to the chosen addresses", async () => {
    expect((await saveJobSettingsAction({ ...base, voicemailKeepDays: "3" })).ok).toBe(false);
    expect((await saveJobSettingsAction({ ...base, backupWeekday: "Someday" })).ok).toBe(false);
    expect((await saveJobSettingsAction({ ...base, emails: "not-an-email" })).ok).toBe(false);
    expect((await saveJobSettingsAction({ ...base, backupWeekday: "Monday", voicemailKeepDays: "60", emails: "a@example.com, b@example.com" })).ok).toBe(true);
    await runJob("Address re-checks (test)", async () => {
      throw new Error("boom");
    }, { tries: 1, waitMs: 0 });
    expect(mails).toEqual(["a@example.com", "b@example.com"]);
  });
});

describe("Item 70: every job that runs is on the Jobs list", () => {
  it("each runJob name is listed, so the Owner can see it and turn off the ones that are not locked", async () => {
    const { readFileSync, readdirSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { JOB_LIST, jobBase } = await import("@/lib/job-settings");
    const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : /\.tsx?$/.test(f) ? [join(d, f)] : []));
    const used = new Set<string>();
    for (const f of files("src")) for (const m of readFileSync(f, "utf8").matchAll(/runJob\(\s*"([^"]+)"/g)) used.add(jobBase(m[1]));
    const listed = new Set<string>(JOB_LIST.map((j) => j.name));
    expect([...used].filter((n) => !listed.has(n))).toEqual([]);
  });
});
