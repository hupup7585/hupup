import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";

/* CR-B133, A786, A787, A788 (msg-other, Dec 3, 2026): Google Calendar sync, Off by default. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { daysAheadOf, eventId, eventsFor, runCalendarSync, setExcluded } from "@/lib/google-calendar";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const saJson = JSON.stringify({ client_email: "sync@proj.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
const now = new Date("2026-12-08T17:00:00Z");
const set = async (k: string, v: unknown) => (await saveSetting(k as never, v as never), clearSettingsCache());
const calls: { method: string; url: string; body?: string }[] = [];
const fetcher = (async (url: string, init: RequestInit) => {
  calls.push({ method: String(init.method), url: String(url), body: init.body ? String(init.body) : undefined });
  if (String(url).includes("oauth2")) return new Response(JSON.stringify({ access_token: "tok" }), { status: 200 });
  if (init.method === "PUT") return new Response("", { status: 404 }); // new event: insert
  return new Response("{}", { status: 200 });
}) as unknown as typeof fetch;
let order = 0;
let driver = 0;

beforeAll(async () => {
  [{ id: driver }] = await db.insert(schema.adminUsers).values({ name: "Yossi", phone: "+18455550111", role: "delivery", googleEmail: "yossi@example.com" }).returning();
  const [c] = await db.insert(schema.customers).values({ name: "T", phone: "+18455550100", email: "t@example.com" }).returning();
  [{ id: order }] = await db.insert(schema.orders).values({ customerId: c.id, channel: "POS", deliveryAddress: "1 Test Rd, Monroe NY", subtotalCents: 0, eventDate: "2026-12-10", pickupDate: "2026-12-11", status: "CONFIRMED", deliveryTime: "9:30", deliveryDriverId: driver } as never).returning();
});
beforeEach(() => {
  calls.length = 0;
});

describe("Google Calendar sync", () => {
  it("Off by default, with settings, a job and an Owner-only page", () => {
    expect(SETTING_DEFAULTS.calendarSyncOn).toBe(false);
    expect(SETTING_DEFAULTS.calendarStaffOn).toBe(false);
    expect(readFileSync("src/lib/job-settings.ts", "utf8")).toContain('"Google Calendar sync"');
    expect(readFileSync("src/app/admin/(app)/calendar-sync/page.tsx", "utf8")).toContain('requireOwner("/admin/calendar-sync")');
    expect(readFileSync("src/app/admin/(app)/calendar-sync/actions.ts", "utf8")).toContain('s.role !== "owner"');
  });

  it("events: timed delivery, all-day pickup, no customer phone or email, valid Google ids", () => {
    const ev = eventsFor({ id: order, status: "CONFIRMED", eventDate: "2026-12-10", pickupDate: "2026-12-11", deliveryAddress: "1 Test Rd", deliveryTime: "9:30", deliveryDriverId: null, pickupDriverId: null }, "co@group.calendar.google.com");
    expect(ev[0].body.start).toEqual({ dateTime: "2026-12-10T09:30:00", timeZone: "America/New_York" });
    expect(ev[1].body.start).toEqual({ date: "2026-12-11" });
    // audit (Dec 3): typed times with AM/PM are timed events too; unreadable text stays all day
    const at = (t: string) => eventsFor({ id: order, status: "CONFIRMED", eventDate: "2026-12-10", pickupDate: "2026-12-11", deliveryAddress: "1 Test Rd", deliveryTime: t, deliveryDriverId: null, pickupDriverId: null }, "c")[0].body.start;
    expect(at("2:15 PM")).toEqual({ dateTime: "2026-12-10T14:15:00", timeZone: "America/New_York" });
    expect(at("9am")).toEqual({ dateTime: "2026-12-10T09:00:00", timeZone: "America/New_York" });
    expect(at("morning")).toEqual({ date: "2026-12-10" });
    expect(ev[1].body.end).toEqual({ date: "2026-12-12" });
    expect(JSON.stringify(ev)).not.toMatch(/8455550100|t@example\.com/);
    // audit (Dec 4): late deliveries end at 23:59, never at their own start time
    const late = eventsFor({ id: order, status: "CONFIRMED", eventDate: "2026-12-10", pickupDate: "2026-12-11", deliveryAddress: "", deliveryTime: "11:30 PM", deliveryDriverId: null, pickupDriverId: null }, "c")[0].body;
    expect(late.end).toEqual({ dateTime: "2026-12-10T23:59:00", timeZone: "America/New_York" });
    expect(eventId(order, "d", "x")).toMatch(/^[a-v0-9]{5,1024}$/);
  });

  it("Off = nothing; On without setup = nothing", async () => {
    expect(await runCalendarSync({ now, fetcher, saJson })).toMatchObject({ skipped: "switch off" });
    await set("calendarSyncOn", true);
    expect(await runCalendarSync({ now, fetcher, saJson: "" })).toMatchObject({ skipped: expect.stringContaining("not set up") });
    expect(calls).toEqual([]);
  });

  it("company calendar, then each driver's own calendar; unchanged orders are not sent again", async () => {
    await set("calendarCompanyId", "co@group.calendar.google.com");
    expect(await runCalendarSync({ now, fetcher, saJson })).toEqual({ put: 2, removed: 0, failed: 0 });
    expect(calls.filter((c) => c.method === "POST" && c.url.includes("/events")).length).toBe(2);
    expect(await runCalendarSync({ now, fetcher, saJson })).toEqual({ put: 0, removed: 0, failed: 0 });
    await set("calendarStaffOn", true);
    expect(await runCalendarSync({ now, fetcher, saJson })).toEqual({ put: 1, removed: 0, failed: 0 });
    expect(calls.some((c) => c.url.includes(encodeURIComponent("yossi@example.com")))).toBe(true);
  });

  it("a left-out order (A788) and a cancelled order lose their events", async () => {
    await setExcluded(order, true, { userId: 1 });
    expect(await runCalendarSync({ now, fetcher, saJson })).toEqual({ put: 0, removed: 3, failed: 0 });
    expect(calls.filter((c) => c.method === "DELETE").length).toBe(3);
    await setExcluded(order, false, { userId: 1 });
    expect((await runCalendarSync({ now, fetcher, saJson })).put).toBe(3);
    await db.update(schema.orders).set({ status: "CANCELLED" } as never);
    expect((await runCalendarSync({ now, fetcher, saJson })).removed).toBe(3);
    const log = await db.select().from(schema.auditLog);
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(["calendar.excluded", "calendar.included"]));
  });

  it("audit (Dec 4): an order moved past the 90-day window loses its old event; a past order keeps it", async () => {
    await db.update(schema.orders).set({ status: "CONFIRMED", eventDate: "2026-12-10", pickupDate: "2026-12-11" } as never);
    await runCalendarSync({ now, fetcher, saJson });
    calls.length = 0;
    await db.update(schema.orders).set({ eventDate: "2027-06-01", pickupDate: "2027-06-02" } as never);
    expect((await runCalendarSync({ now, fetcher, saJson })).removed).toBe(3);
    await db.update(schema.orders).set({ eventDate: "2026-12-10", pickupDate: "2026-12-11" } as never);
    expect((await runCalendarSync({ now, fetcher, saJson })).put).toBe(3);
    calls.length = 0;
    expect(await runCalendarSync({ now: new Date("2027-01-20T17:00:00Z"), fetcher, saJson })).toMatchObject({ removed: 0 });
    expect(calls.filter((c) => c.method === "DELETE")).toEqual([]);
  });
  it("audit (Dec 4): days ahead is the Owner's setting (90 to start, 7 to 365)", async () => {
    expect(SETTING_DEFAULTS.calendarDaysAhead).toBe("90");
    expect([daysAheadOf("30"), daysAheadOf("3"), daysAheadOf("x"), daysAheadOf("365")]).toEqual([30, 90, 90, 365]);
    await db.update(schema.orders).set({ status: "CONFIRMED", eventDate: "2027-01-20", pickupDate: "2027-01-21" } as never);
    await set("calendarDaysAhead", "30");
    await runCalendarSync({ now, fetcher, saJson });
    calls.length = 0;
    await set("calendarDaysAhead", "60");
    expect((await runCalendarSync({ now, fetcher, saJson })).put).toBe(3);
  });
});
