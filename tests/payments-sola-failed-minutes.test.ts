import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Payments deep audit (Dec 4, 2026): the "Sola failed" Owner email came at most once every 30 minutes (per place and
 * kind), fixed in code. The minutes are now stripeBackupAlertMinutes in All Settings > Payments (30 as before).
 */
const h = vi.hoisted(() => ({ emails: [] as { subject: string; text: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async (_to: string, subject: string, text: string) => (h.emails.push({ subject, text }), { sent: true }) }));

import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { solaFailed, solaFailedEmailMinutes } from "@/lib/stripe-backup";

beforeAll(() => {
  process.env.ADMIN_EMAIL = "owner@example.com";
});
const ageLog = (mins: number) => db.execute(sql`UPDATE audit_log SET created_at = now() - make_interval(mins => ${mins}::int) WHERE action LIKE 'payment.sola_failed_%'`);

describe("Sola failed email: minutes between emails are editable", () => {
  it("defaults to 30 as before; bad values fall back to 30", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).stripeBackupAlertMinutes).toBe("30");
    expect(solaFailedEmailMinutes({})).toBe(30);
    expect(solaFailedEmailMinutes({ stripeBackupAlertMinutes: "2" })).toBe(30);
    expect(solaFailedEmailMinutes({ stripeBackupAlertMinutes: "abc" })).toBe(30);
    expect(solaFailedEmailMinutes({ stripeBackupAlertMinutes: "60" })).toBe(60);
    expect(configDef("stripeBackupAlertMinutes")?.group).toBe("Payments");
  });

  it("30 minutes: a second failure 20 minutes later logs but does not email; with 10 minutes it emails again", async () => {
    await solaFailed("website", "down", { orderId: null, backupUsed: false });
    expect(h.emails).toHaveLength(1);
    expect(h.emails[0].text).toContain("at most once every 30 minutes");
    await ageLog(20);
    await solaFailed("website", "down", { orderId: null, backupUsed: false });
    expect(h.emails).toHaveLength(1);
    const logged = await db.execute(sql`SELECT count(*)::int AS n FROM audit_log WHERE action = 'payment.sola_failed_website'`);
    expect((logged.rows[0] as { n: number }).n).toBe(2);
    await saveSetting("stripeBackupAlertMinutes" as never, "10" as never);
    await ageLog(20);
    await solaFailed("website", "down", { orderId: null, backupUsed: false });
    expect(h.emails).toHaveLength(2);
    expect(h.emails[1].text).toContain("at most once every 10 minutes");
    await saveSetting("stripeBackupAlertMinutes" as never, "30" as never);
  });
});
