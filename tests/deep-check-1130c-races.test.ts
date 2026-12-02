import { beforeEach, describe, expect, it, vi } from "vitest";

/* Races on the payment-link timer: two tabs pressing "add 3 minutes" at once, and Sola's declined notice arriving twice at once. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addMinutesToHold, holdAfterDecline, keepHoldWhileActive } from "@/lib/late-payment";

const MIN = 60_000;
const t0 = new Date("2026-12-01T15:00:00Z");
const at = (m: number) => new Date(t0.getTime() + m * MIN);
const end = async (id: number) => ((await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].holdExpiresAt!.getTime() - t0.getTime()) / MIN;
async function order() {
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", holdExpiresAt: at(10) }).returning();
  return o.id;
}

describe("Deep check Nov 30 (06:15 merge, item 25): timer races", () => {
  // Card statuses (Abraham, Dec 2, 2026, 3:01 PM ET): the default is now 10 minutes; this file checks the mechanism with 5
  beforeEach(async () => {
    await (await import("@/lib/settings")).saveSetting("payDeclineMinutes" as never, "5" as never, null, "test");
  });
  it("two tabs press the last 'add 3 minutes' at once: added once (max 2 uses per link)", async () => {
    const id = await order();
    await keepHoldWhileActive([id], at(0));
    expect((await addMinutesToHold([id], at(9))).ok).toBe(true); // 1st use, ends 13
    const [x, y] = await Promise.all([addMinutesToHold([id], at(12.5)), addMinutesToHold([id], at(12.5))]);
    expect([x.ok, y.ok].filter(Boolean)).toHaveLength(1);
    expect(await end(id)).toBe(16);
  });
  it("the same declined notice twice at the same moment: 5 minutes once", async () => {
    const id = await order();
    await Promise.all([holdAfterDecline([id], "dup-1", at(9)), holdAfterDecline([id], "dup-1", at(9))]);
    expect(await end(id)).toBe(15);
  });
});
