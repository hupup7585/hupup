import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* New plan A50 (Dec 3, 2026): a separate Owner alert for a paid short-notice order, Off until the Owner turns it on. */
const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }), sendSms: async () => ({ sent: true }) }));

import { SETTING_DEFAULTS, clearSettingsCache } from "@/lib/settings";
import { publishNow } from "@/lib/setting-publish";
import { ALERTS_KEY, OWNER_ALERT_LIST } from "@/lib/owner-alert-routes";
import { dayStartNY, isShortNotice, shortNoticeAlert } from "@/lib/short-notice-alert";

process.env.ADMIN_EMAIL = "owner@example.com";
const now = new Date("2026-12-08T15:00:00Z"); // Tue Dec 8, 10:00 AM New York
beforeEach(() => {
  h.emails = [];
});

describe("A50: short-notice order alert", () => {
  it("the day starts at midnight New York time; today and tomorrow are within 24 hours", () => {
    expect(dayStartNY("2026-12-09").toISOString()).toBe("2026-12-09T05:00:00.000Z");
    expect(dayStartNY("2026-07-09").toISOString()).toBe("2026-07-09T04:00:00.000Z");
    expect(["2026-12-08", "2026-12-09", "2026-12-10"].map((d) => isShortNotice(d, 24, now))).toEqual([true, true, false]);
    expect(isShortNotice("2026-12-10", 48, now)).toBe(true);
  });
  it("Off by default: no alert", async () => {
    expect(OWNER_ALERT_LIST.find((a) => a.id === "short_notice_order")?.defaultOff).toBe(true);
    expect(SETTING_DEFAULTS.shortNoticeHours).toBe("24");
    expect(await shortNoticeAlert("1001", ["2026-12-09"], now)).toBe(false);
    expect(h.emails).toEqual([]);
  });
  it("On: one alert for a short-notice day, none for a later one", async () => {
    await publishNow(ALERTS_KEY, JSON.stringify({ routes: { short_notice_order: { on: true, via: "email", staff: [] } }, infoTextPhone: "" }), null, "test");
    clearSettingsCache();
    expect(await shortNoticeAlert("1002", ["2026-12-12"], now)).toBe(false);
    expect(await shortNoticeAlert("1001", ["2026-12-09"], now)).toBe(true);
    expect(h.emails).toHaveLength(1);
    expect(h.emails[0]).toMatch(/^Short-notice order #1001 for /);
  });
  it("runs after every paid order's notices", () => {
    expect(readFileSync("src/lib/payment-result.ts", "utf8")).toContain('shortNoticeAlert(num, days.map((d) => d.order.eventDate))');
  });
});
