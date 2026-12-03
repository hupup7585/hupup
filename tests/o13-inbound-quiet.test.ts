import { beforeEach, describe, expect, it, vi } from "vitest";

/* O-13 (deep check, Dec 2, 2026): no email at info@ for N days = an Owner alert (off by default, once a day). */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string }[], fail: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendEmail: async (to: string, subject: string) => (h.fail ? { sent: false } : (h.emails.push({ to, subject }), { sent: true })),
  sendSms: async () => ({ sent: true }),
}));

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache } from "@/lib/settings";
import { publishNow } from "@/lib/setting-publish";
import { ALERTS_KEY } from "@/lib/owner-alert-routes";
import { inboundQuiet, inboundQuietAlert } from "@/lib/inbound-quiet";

process.env.ADMIN_EMAIL = "owner@example.com";
const DAY = 86_400_000;
const now = new Date("2026-12-03T12:00:00Z");
beforeEach(() => {
  h.emails = [];
});

describe("no email received at info@", () => {
  it("off by default: no alert even when quiet; 3 days to start", async () => {
    expect(SETTING_DEFAULTS.inboundQuietDays).toBe("3");
    await db.insert(schema.inboxEmails).values({ fromAddress: "a@example.com", receivedAt: new Date(now.getTime() - 5 * DAY) });
    expect((await inboundQuiet(now)).quiet).toBe(true);
    expect(await inboundQuietAlert(now)).toEqual({ alerted: false, quiet: false });
    expect(h.emails).toEqual([]);
  });
  it("on: one alert to the Owner, then not again the same day; mail arriving ends it", async () => {
    await publishNow(ALERTS_KEY, JSON.stringify({ routes: { no_inbound_email: { on: true, via: "email", staff: [] } }, infoTextPhone: "" }), null, "test");
    clearSettingsCache();
    expect((await inboundQuietAlert(now)).alerted).toBe(true);
    expect(h.emails).toEqual([{ to: "owner@example.com", subject: "No email has reached info@ for 3 days" }]);
    expect((await inboundQuietAlert(new Date(now.getTime() + 3 * 3_600_000))).alerted).toBe(false);
    await db.insert(schema.inboxEmails).values({ fromAddress: "b@example.com", receivedAt: new Date(now.getTime() + DAY) });
    expect((await inboundQuietAlert(new Date(now.getTime() + 2 * DAY))).quiet).toBe(false);
  });
  it("a failed send is tried again on the next run, not held back for a day (audit, Dec 3)", async () => {
    const t = new Date(now.getTime() + 10 * DAY); // alerts still on; the last mail came 9 days before
    h.fail = true;
    expect(await inboundQuietAlert(t)).toEqual({ alerted: false, quiet: true });
    h.fail = false;
    expect((await inboundQuietAlert(new Date(t.getTime() + 3_600_000))).alerted).toBe(true);
    expect(h.emails).toHaveLength(1);
    expect((await inboundQuietAlert(new Date(t.getTime() + 2 * 3_600_000))).alerted).toBe(false);
  });
  it("runs with the full jobs and shows on the Dashboard", () => {
    expect(readFileSync("src/app/api/cron/frequent/route.ts", "utf8")).toContain("inboundQuietAlert()");
    expect(readFileSync("src/app/admin/(app)/page.tsx", "utf8")).toContain("<InboundQuietWarning />");
  });
});
