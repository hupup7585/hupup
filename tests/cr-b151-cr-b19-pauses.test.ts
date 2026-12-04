import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* CR-B151 (pause one order / one customer) and CR-B19 (pause one service); all Off by default. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { CUSTOMER_PAUSED, ORDER_PAUSED, emailPaused, setPaused, textPaused } from "@/lib/automation-pause";
import { runCalendarSync } from "@/lib/google-calendar";

const set = async (k: string, v: unknown) => (await saveSetting(k as never, v as never), clearSettingsCache());
let cust = 0;
beforeAll(async () => {
  [{ id: cust }] = await db.insert(schema.customers).values({ name: "T", phone: "+18455550100", email: "t@example.com" }).returning();
});

describe("pauses", () => {
  it("all Off by default", () => {
    for (const k of ["pausesOn", "pauseTexts", "pauseEmails", "pauseCalendarSync", "pauseWeather"]) expect((SETTING_DEFAULTS as Record<string, unknown>)[k]).toBe(false);
  });

  it("a listed order or customer: nothing held while the switch is Off", async () => {
    await setPaused("order", 42, true, { userId: 1 });
    await setPaused("customer", cust, true, { userId: 1 });
    expect(await textPaused({ event: "day_before", orderId: 42 })).toBeNull();
    expect(await emailPaused({ to: "t@example.com", kind: "auto" })).toBeNull();
  });

  it("On: automatic messages held; staff-typed and codes still go; taking it off releases", async () => {
    await set("pausesOn", true);
    expect(await textPaused({ event: "day_before", orderId: 42 })).toBe(ORDER_PAUSED);
    expect(await textPaused({ event: "day_before", customerId: cust })).toBe(CUSTOMER_PAUSED);
    expect(await textPaused({ event: "staff_reply", orderId: 42 })).toBeNull();
    expect(await textPaused({ event: "login_code", orderId: 42 })).toBeNull();
    expect(await emailPaused({ to: "t@example.com", kind: "auto" })).toBe(CUSTOMER_PAUSED);
    expect(await emailPaused({ to: " T@Example.COM ", kind: "auto" })).toBe(CUSTOMER_PAUSED); // any capitals or spaces
    expect(await emailPaused({ to: "t@example.com", staffTyped: true })).toBeNull();
    expect(await emailPaused({ to: "other@example.com" })).toBeNull();
    await setPaused("order", 42, false, { userId: 1 });
    expect(await textPaused({ event: "day_before", orderId: 42 })).toBeNull();
    const log = await db.select().from(schema.auditLog);
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(["pause.on", "pause.off"]));
  });

  it("one service: texts, emails, calendar; sign-in codes always go", async () => {
    await set("pauseTexts", true);
    expect(await textPaused({ event: "staff_reply" })).toMatch(/texts are paused/);
    expect(await textPaused({ event: "login_code" })).toBeNull();
    await set("pauseEmails", true);
    expect(await emailPaused({ to: "x@example.com", staffTyped: true })).toMatch(/emails are paused/);
    expect(await emailPaused({ to: "x@example.com", kind: "code" })).toBeNull();
    await set("calendarSyncOn", true);
    await set("pauseCalendarSync", true);
    expect(await runCalendarSync({ saJson: "{}" })).toMatchObject({ skipped: "paused (All Settings)" });
  });

  it("hooked into every text and email; the page is Owner only", () => {
    expect(readFileSync("src/lib/sms.ts", "utf8")).toContain("textPaused(input)");
    expect(readFileSync("src/lib/notify.ts", "utf8")).toContain("emailPaused({ to, kind: opts.kind, staffTyped: opts.record === false })");
    expect(readFileSync("src/lib/weather-alerts.ts", "utf8").match(/s\.pauseWeather === true/g)?.length).toBe(2);
    expect(readFileSync("src/app/admin/(app)/pauses/actions.ts", "utf8")).toContain('s.role !== "owner"');
  });
});
