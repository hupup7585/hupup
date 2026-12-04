import { beforeAll, describe, expect, it, vi } from "vitest";

/* Admin idea #2 (Abraham, Dec 4, 2026): the Owner daily summary email (orders, money, calls, problems). Owner alert
   owner_day_summary, Off to start. Free (Resend). Nothing is really sent in the test. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS, clearSettingsCache } from "@/lib/settings";
import { OWNER_ALERT_LIST, ALERTS_KEY } from "@/lib/owner-alert-routes";
import { configDef } from "@/lib/config-registry";
import { parseSections, sectionsRule, sendOwnerDaySummary, dayFacts, quietDay } from "@/lib/owner-day-summary";

const MON = new Date("2026-12-08T11:00:00Z"); // Tuesday morning: the summary covers Monday, December 7
const sent: { to: string; subject: string; body: string }[] = [];
const send = async (to: string, subject: string, body: string) => { sent.push({ to, subject, body }); return { sent: true }; };
const alertOn = async (on: boolean) => { await saveSetting(ALERTS_KEY as never, JSON.stringify({ routes: { owner_day_summary: { on, via: "email", staff: [] } }, infoTextPhone: "" }) as never); clearSettingsCache(); };

beforeAll(async () => {
  process.env.ADMIN_EMAIL = "owner@example.com";
  const at = new Date("2026-12-07T16:00:00Z");
  await db.insert(schema.orders).values([
    { status: "CONFIRMED", channel: "WEB", eventDate: "2026-12-20", pickupDate: "2026-12-21", subtotalCents: 20000, totalCents: 20000, createdAt: at },
    { status: "CONFIRMED", channel: "IVR", eventDate: "2026-12-21", pickupDate: "2026-12-22", subtotalCents: 15000, totalCents: 15000, createdAt: at },
    { status: "CANCELLED", channel: "WEB", eventDate: "2026-12-22", pickupDate: "2026-12-23", subtotalCents: 9000, totalCents: 9000, createdAt: at },
  ] as never);
  await db.insert(schema.callSessions).values([
    { callSid: "CA1", outcome: "checked_out", status: "completed", startedAt: at },
    { callSid: "CA2", outcome: "dropped", status: "completed", startedAt: at },
    { callSid: "CA3", outcome: "forwarded", status: "completed", startedAt: at },
  ]);
  const [box] = await db.insert(schema.voicemailBoxes).values({ name: "Main" }).returning();
  await db.insert(schema.voicemails).values({ boxId: box.id, recordingSid: "RE1", recordingUrl: "https://api.twilio.com/x", createdAt: at } as never);
  await db.insert(schema.errorLog).values({ at, where: "sms", message: "A text could not be sent" });
});

describe("Admin idea #2: Owner daily summary", () => {
  it("Off to start: a new Owner alert, Off; options shown in Admin", () => {
    expect(OWNER_ALERT_LIST.find((a) => a.id === "owner_day_summary")!.defaultOff).toBe(true);
    expect(SETTING_DEFAULTS.ownerSummarySkipQuiet).toBe(false);
    expect(parseSections(SETTING_DEFAULTS.ownerSummarySections)).toEqual(["orders", "money", "calls", "problems"]);
    expect(configDef("ownerSummarySections")).toBeTruthy();
    expect(sectionsRule("orders, calls")).toBeNull();
    expect(sectionsRule("orders, weather")).toMatch(/weather/);
  });
  it("Off: nothing is sent", async () => {
    expect(await sendOwnerDaySummary(MON, { send })).toEqual({ sent: [], off: true });
    expect(sent).toHaveLength(0);
  });
  it("counts yesterday's orders, calls, voicemails and problems", async () => {
    const f = await dayFacts("2026-12-07", ["orders", "calls", "problems"]);
    expect(f.orders).toMatchObject({ made: 2, madeCents: 35000, cancelled: 1, byChannel: { WEB: 1, IVR: 1 } });
    expect(f.calls).toMatchObject({ total: 3, booked: 1, dropped: 1, forwarded: 1, voicemails: 1, unheard: 1 });
    expect(f.problems.count).toBe(1);
    expect(quietDay(f)).toBe(false);
    expect(quietDay(await dayFacts("2026-12-01", ["orders"]))).toBe(true);
  });
  it("On: one email to the Owner with every part; sent once per day", async () => {
    await alertOn(true);
    const r = await sendOwnerDaySummary(MON, { send });
    expect(r.sent).toEqual(["2026-12-07"]);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("owner@example.com");
    expect(sent[0].subject).toBe("Hup Up Attractions: daily summary for Monday, December 7");
    for (const part of ["Orders:", "Money:", "Calls:", "Calls to the hotline: 3", "Voicemails: 1 (1 not heard yet)", "Problems: 1", "A text could not be sent"]) expect(sent[0].body).toContain(part);
    expect(sent[0].body).toMatch(/New bookings: 2 \(\$350(\.00)?\): 1 website, 1 phone/);
    expect(await sendOwnerDaySummary(MON, { send })).toEqual({ sent: [] });
    expect(sent).toHaveLength(1);
  });
  it("only the parts chosen", async () => {
    await saveSetting("ownerSummarySections" as never, "calls" as never);
    clearSettingsCache();
    const r = await sendOwnerDaySummary(new Date("2026-12-09T11:00:00Z"), { send });
    expect(r.sent).toEqual(["2026-12-08"]);
    expect(sent[1].body).toContain("Calls:");
    expect(sent[1].body).not.toContain("Orders:");
    expect(sent[1].body).not.toContain("Money:");
  });
  it("held on Shabbos; the next day sends the days held together; a quiet day is left out only with that option on", async () => {
    expect(await sendOwnerDaySummary(new Date("2026-12-12T15:00:00Z"), { send })).toEqual({ sent: [], held: "2026-12-12" });
    await saveSetting("ownerSummarySkipQuiet" as never, true as never);
    clearSettingsCache();
    const r = await sendOwnerDaySummary(new Date("2026-12-13T11:00:00Z"), { send });
    expect(r.sent).toEqual([]);
    expect(r.skipped).toEqual(["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"]);
    expect(sent).toHaveLength(2);
    await alertOn(false);
  });
});
