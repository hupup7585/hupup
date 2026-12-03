import { beforeEach, describe, expect, it, vi } from "vitest";

/* O-21 (deep check, Dec 2, 2026): problems are kept in the error log (60 days), shown in System status, and summed up
   by email once a day only when the Owner turns the "problems_summary" alert on (off by default). */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }),
  sendSms: async () => ({ sent: true }),
}));

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { clearSettingsCache } from "@/lib/settings";
import { publishNow } from "@/lib/setting-publish";
import { ALERTS_KEY } from "@/lib/owner-alert-routes";
import { dailyProblems, logProblem, recentProblems } from "@/lib/error-log";
import { runJob } from "@/lib/jobs";

process.env.ADMIN_EMAIL = "owner@example.com";
const DAY = 86_400_000;
beforeEach(() => {
  h.emails = [];
});

describe("error log", () => {
  it("a job that fails after its tries is logged and shown", async () => {
    await runJob("Test job", async () => {
      throw new Error("R2 is down");
    }, { tries: 1, waitMs: 0 });
    const rows = await recentProblems();
    expect(rows[0]).toMatchObject({ where: "Scheduled job: Test job", message: "R2 is down" });
    expect(readFileSync("src/app/admin/(app)/status/page.tsx", "utf8")).toContain("Problems in the Last 7 Days");
  });
  it("summary off by default: nothing emailed; problems older than 60 days are dropped", async () => {
    await db.insert(schema.errorLog).values({ where: "Old", message: "x", at: new Date(Date.now() - 61 * DAY) });
    h.emails = [];
    const r = await dailyProblems();
    expect(r.removed).toBe(1);
    expect(r.sent).toBe(false);
    expect(h.emails.filter((e) => e.subject.includes("problem"))).toEqual([]);
  });
  it("on: one email with the new problems, then nothing until there are new ones", async () => {
    await publishNow(ALERTS_KEY, JSON.stringify({ routes: { problems_summary: { on: true, via: "email", staff: [] } }, infoTextPhone: "" }), null, "test");
    clearSettingsCache();
    await logProblem("Books: a payment could not be booked", new Error("locked month"), 42);
    const r = await dailyProblems();
    expect(r.sent).toBe(true);
    const e = h.emails.find((x) => x.subject.includes("problem"))!;
    expect(e.to).toBe("owner@example.com");
    expect(e.text).toContain("order #42");
    h.emails = [];
    expect((await dailyProblems()).count).toBe(0);
  });
});
