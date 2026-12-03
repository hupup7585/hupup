import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* A47 (msg-other, Dec 3, 2026): evening reminder text to drivers and helpers; switch shiftRemindersOn, Off (costs texts). */
const h = vi.hoisted(() => ({ texts: [] as { to: string; body: string }[], fail: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async (to: string, body: string) => (h.fail ? { sent: false } : (h.texts.push({ to, body }), { sent: true })) }));

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";
import { hourOf, minutesOf, runShiftReminders, shiftText, shiftsOn } from "@/lib/shift-reminders";

const evening = new Date("2026-12-08T23:30:00Z"); // 6:30 PM New York, Tue Dec 8
const afternoon = new Date("2026-12-08T20:00:00Z"); // 3 PM New York
const set = async (k: string, v: unknown) => (await saveSetting(k as never, v as never), clearSettingsCache());
let driver = 0;
let helper = 0;

beforeAll(async () => {
  [{ id: driver }] = await db.insert(schema.adminUsers).values({ name: "Yossi Klein", phone: "+18455550111", role: "delivery" }).returning();
  [{ id: helper }] = await db.insert(schema.adminUsers).values({ name: "Moshe", phone: "+18455550112", role: "delivery" }).returning();
  const [c] = await db.insert(schema.customers).values({ name: "T", phone: "+18455550100" }).returning();
  const base = { customerId: c.id, channel: "POS", deliveryAddress: "1 Test Rd, Monroe NY", subtotalCents: 0 };
  await db.insert(schema.orders).values({ ...base, eventDate: "2026-12-09", pickupDate: "2026-12-10", status: "CONFIRMED", deliveryDriverId: driver, deliveryHelperId: helper, deliveryTime: "10:00" } as never);
  await db.insert(schema.orders).values({ ...base, eventDate: "2026-12-09", pickupDate: "2026-12-10", status: "CONFIRMED", deliveryDriverId: driver, deliveryTime: "09:00" } as never);
  await db.insert(schema.orders).values({ ...base, eventDate: "2026-12-08", pickupDate: "2026-12-09", status: "DELIVERED", pickupDriverId: driver } as never);
  await db.insert(schema.orders).values({ ...base, eventDate: "2026-12-09", pickupDate: "2026-12-10", status: "CANCELLED", deliveryDriverId: helper } as never);
});
beforeEach(() => {
  h.texts = [];
  h.fail = false;
});

describe("A47 staff shift reminders", () => {
  it("Off by default; hour 18; listed with a rule and an explanation; in the jobs list", () => {
    expect(SETTING_DEFAULTS.shiftRemindersOn).toBe(false);
    expect(SETTING_DEFAULTS.shiftReminderHour).toBe("18");
    expect(validateConfig(configDef("shiftReminderHour")!, "25")).toMatchObject({ ok: false });
    expect(validateConfig(configDef("shiftReminderHour")!, "19")).toMatchObject({ ok: true });
    expect(hourOf("x")).toBe(18);
    expect(readFileSync("src/lib/config-explanations.ts", "utf8")).toContain("shiftRemindersOn:");
    expect(readFileSync("src/lib/job-settings.ts", "utf8")).toContain('"Staff shift reminders"');
  });

  it("counts deliveries and pickups per person, skipping cancelled orders", async () => {
    const s = await shiftsOn("2026-12-09");
    expect(s.find((x) => x.userId === driver)).toEqual({ userId: driver, deliveries: 2, pickups: 1, firstTime: "09:00" });
    expect(s.find((x) => x.userId === helper)).toEqual({ userId: helper, deliveries: 1, pickups: 0, firstTime: "10:00" });
    expect(shiftText("Yossi Klein", "2026-12-09", s.find((x) => x.userId === driver)!)).toBe("Hup Up Attractions: hi Yossi, reminder for tomorrow, Wednesday, December 9: 2 deliveries and 1 pickup. First delivery 09:00. Your stops are in Admin > Deliveries.");
  });

  it("typed delivery times are compared as clock times, not as text (audit Dec 3)", () => {
    expect(minutesOf("9:00 AM")).toBeLessThan(minutesOf("10:00 AM"));
    expect(minutesOf("2pm")).toBe(14 * 60);
    expect(minutesOf("12:30 pm")).toBe(12 * 60 + 30);
    expect(minutesOf("12 am")).toBe(0);
    expect(minutesOf("09:00")).toBe(9 * 60);
    expect(minutesOf("morning")).toBe(24 * 60);
    expect(minutesOf("")).toBe(24 * 60);
    expect(minutesOf("13 pm")).toBe(24 * 60);
  });

  it("Off = nothing; before the hour = nothing; then once per person; a failed text is tried again", async () => {
    expect(await runShiftReminders(evening)).toBeNull();
    await set("shiftRemindersOn", true);
    expect(await runShiftReminders(afternoon)).toEqual({ sent: 0, failed: 0 });
    h.fail = true;
    expect(await runShiftReminders(evening)).toEqual({ sent: 0, failed: 2 });
    h.fail = false;
    expect(await runShiftReminders(evening)).toEqual({ sent: 2, failed: 0 });
    expect(h.texts.map((t) => t.to).sort()).toEqual(["+18455550111", "+18455550112"]);
    expect(await runShiftReminders(evening)).toEqual({ sent: 0, failed: 0 });
  });
});
