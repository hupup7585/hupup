import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* New plan A846 (Dec 3, 2026): staff problem reports, Off by default; logged, emailed, 10 a day per person. */
const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }) }));

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { BUG_REPORTS_PER_DAY, fileBugReport } from "@/lib/bug-reports";

process.env.ADMIN_EMAIL = "owner@example.com";
const driver = { userId: 7, name: "Yossi", role: "delivery" };
beforeEach(() => {
  h.emails = [];
});

describe("A846: Report a Problem", () => {
  it("Off by default; the page and the action both check the switch; every role can open it", () => {
    expect(SETTING_DEFAULTS.bugReportOn).toBe(false);
    expect(readFileSync("src/app/admin/report-problem/actions.ts", "utf8")).toContain("bugReportOn !== true");
    expect(readFileSync("src/app/admin/report-problem/page.tsx", "utf8")).toContain('requireStaff(["owner", "secretary", "delivery"])');
  });
  it("a report goes to the problems log, the Activity log and the Owner's email", async () => {
    expect(await fileBugReport(driver, { what: "  ", where: "" })).toEqual({ ok: false, error: "empty" });
    expect(await fileBugReport(driver, { what: "The map link opens the wrong town", where: "Deliveries" })).toEqual({ ok: true });
    expect(h.emails).toEqual(["Hup Up Attractions: Yossi reported a problem"]);
    const log = await db.select().from(schema.errorLog);
    expect(log.at(-1)).toMatchObject({ where: "Staff report from Yossi (delivery) on Deliveries", message: "The map link opens the wrong town" });
  });
  it("at most 10 a day per person", async () => {
    for (let i = 1; i < BUG_REPORTS_PER_DAY; i++) expect((await fileBugReport(driver, { what: `r${i}`, where: "" })).ok).toBe(true);
    expect(await fileBugReport(driver, { what: "one more", where: "" })).toEqual({ ok: false, error: "limit" });
    expect((await fileBugReport({ ...driver, userId: 8 }, { what: "another person", where: "" })).ok).toBe(true);
  });
});
