import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check A-23 (Abraham, Dec 2, 2026, 8:40 PM ET): the Owner's own triggers send. Only while "Your own triggers
   send" is on (Off = today: nothing), only with approved template words, once per order, never on Shabbos. */
const sent = vi.hoisted(() => ({ texts: [] as { phone: string; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendOrderText: async (i: { phone: string; body: string }) => (sent.texts.push({ phone: i.phone, body: i.body }), { texted: true, emailed: false, message: "Texted" }),
  sendSms: async () => ({ sent: true }),
  sendEmail: async () => ({ sent: true }),
}));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), bookingLock: (now: Date) => ({ locked: now.toISOString().startsWith("2031-01-04"), opensAt: null }) }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { addDays, todayISO } from "@/lib/dates";
import { runOwnTriggers } from "@/lib/own-triggers";
import { triggerStatus, type CustomTrigger } from "@/lib/message-triggers";

const NOW = new Date("2031-01-07T15:00:00Z"); // a Tuesday, 10 AM Eastern
const trig: CustomTrigger = { id: "t1", name: "Day Before", event: "day_before_delivery", who: "customer", channel: "text", template: "custom.c1", on: true, delayMinutes: 0 };
const templates = (text: string | null) => JSON.stringify({ order: [], off: [], custom: [{ id: "c1", label: "Reminder", use: "other", text, draft: text ? null : "Your Hup Up Attractions delivery is tomorrow." }] });

beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ name: "A23", phone: "+18455550923" }).returning();
  await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: c.id, eventDate: addDays(todayISO(NOW), 1), pickupDate: addDays(todayISO(NOW), 2), subtotalCents: 100, totalCents: 100 });
  await db.insert(schema.orders).values({ status: "CANCELLED", channel: "POS", customerId: c.id, eventDate: addDays(todayISO(NOW), 1), pickupDate: addDays(todayISO(NOW), 2), subtotalCents: 100 });
  await saveSetting("messageTriggers" as never, JSON.stringify([trig]) as never);
});

describe("A-23: the Owner's own triggers", () => {
  it("the badge says where each stands", () => {
    expect(triggerStatus(trig, false, true).label).toBe("Waiting: Own Triggers Sending Is Off");
    expect(triggerStatus(trig, true, false).label).toBe("Waiting: Template Words Not Approved");
    expect(triggerStatus(trig, true, true)).toEqual({ connected: true, label: "Sends by Itself" });
    expect(triggerStatus({ ...trig, event: "other" }, true, true).connected).toBe(false);
  });
  it("Off (default): nothing is sent", async () => {
    await saveSetting("messageTemplates" as never, templates("Your Hup Up Attractions delivery is tomorrow.") as never);
    expect(await runOwnTriggers(NOW)).toEqual({ skipped: "switch off", sent: 0, checked: 0 });
    expect(sent.texts).toEqual([]);
  });
  it("On: a draft template sends nothing; approved words go out once per order, to live orders only", async () => {
    await saveSetting("ownTriggersSendOn" as never, true as never);
    await saveSetting("messageTemplates" as never, templates(null) as never);
    expect((await runOwnTriggers(NOW)).sent).toBe(0);
    await saveSetting("messageTemplates" as never, templates("Your Hup Up Attractions delivery is tomorrow.") as never);
    expect((await runOwnTriggers(NOW)).sent).toBe(1);
    expect(sent.texts).toEqual([{ phone: "+18455550923", body: "Your Hup Up Attractions delivery is tomorrow." }]);
    expect((await runOwnTriggers(NOW)).sent).toBe(0); // once per order
  });
  it("never on Shabbos or Yom Tov", async () => {
    expect(await runOwnTriggers(new Date("2031-01-04T15:00:00Z"))).toEqual({ skipped: "Shabbos or Yom Tov", sent: 0, checked: 0 });
    await saveSetting("ownTriggersSendOn" as never, false as never);
  });
});
