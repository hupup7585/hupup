import { beforeAll, describe, expect, it, vi } from "vitest";

/* Admin deep audit (Dec 4, 2026): an own trigger that alerts the Owner ends with "Order number" and the real order
   number (as on every staff screen), not "Order #" and the record's id. */
const sent = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendOrderText: async () => ({ texted: false, emailed: false }),
  sendSms: async (_to: string, body: string) => (sent.push(body), { sent: true }),
  sendEmail: async () => ({ sent: false }),
}));
process.env.ADMIN_PHONE = "+18455550001";
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), bookingLock: () => ({ locked: false, opensAt: null }) }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { addDays, todayISO } from "@/lib/dates";
import { orderNumber } from "@/lib/order-number";
import { runOwnTriggers } from "@/lib/own-triggers";

const NOW = new Date("2031-01-07T15:00:00Z");
let orderId = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ name: "Owner Alert", phone: "+18455550924" }).returning();
  [{ id: orderId }] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: c.id, eventDate: addDays(todayISO(NOW), 1), pickupDate: addDays(todayISO(NOW), 2), subtotalCents: 100, totalCents: 100 }).returning({ id: schema.orders.id });
  await saveSetting("messageTriggers" as never, JSON.stringify([{ id: "t9", name: "Tell Me", event: "day_before_delivery", who: "owner", channel: "text", template: "custom.c1", on: true, delayMinutes: 0 }]) as never);
  await saveSetting("messageTemplates" as never, JSON.stringify({ order: [], off: [], custom: [{ id: "c1", label: "Alert", use: "other", text: "A delivery is tomorrow.", draft: null }] }) as never);
  await saveSetting("ownTriggersSendOn" as never, true as never);
});

describe("Admin deep audit: own trigger alert to the Owner", () => {
  it("ends with Order number and the real order number", async () => {
    expect((await runOwnTriggers(NOW)).sent).toBe(1);
    expect(sent).toEqual([`A delivery is tomorrow.\n\nOrder number ${orderNumber(orderId)}`]);
    expect(orderNumber(orderId)).not.toBe(String(orderId));
  });
});
