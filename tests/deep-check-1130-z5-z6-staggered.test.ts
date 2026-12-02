import { beforeEach, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 03:00, Z5 and Z6 (Y5 not fixed): the races on the payment-link timer when the two presses (or two
 * copies of a declined notice) are a little apart instead of at the same moment.
 *  Z5: press B passes the "add 3 minutes" check, press A finishes, then B used to read the new end and add 3 more (a 3rd use
 *      on a 2-use link).
 *  Z6: a second copy of the same declined notice that checked "seen?" before the first wrote its row added 5 minutes again.
 * The second caller is paused right after its own reads (the payments-closed check it calls next) while the first one
 * runs to the end. In-memory DB. */
const h = vi.hoisted(() => ({ pause: null as null | (() => Promise<void>) }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/payments-closed", async (orig) => {
  const real = await orig<typeof import("@/lib/payments-closed")>();
  return {
    ...real,
    refusedWindowEnd: async (...a: Parameters<typeof real.refusedWindowEnd>) => {
      const p = h.pause;
      h.pause = null;
      if (p) await p(); // the other caller runs to the end here
      return real.refusedWindowEnd(...a);
    },
  };
});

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

describe("Z5 / Z6: a little apart, still once", () => {
  // Card statuses (Abraham, Dec 2, 2026, 3:01 PM ET): the default is now 10 minutes; this file checks the mechanism with 5
  beforeEach(async () => {
    await (await import("@/lib/settings")).saveSetting("payDeclineMinutes" as never, "5" as never, null, "test");
  });
  it("Z5: press B checked before press A finished: the last use is added once, never a 3rd use", async () => {
    const id = await order();
    await keepHoldWhileActive([id], at(0));
    expect((await addMinutesToHold([id], at(9))).ok).toBe(true); // 1st use: ends at 13
    let a: Awaited<ReturnType<typeof addMinutesToHold>> | null = null;
    h.pause = async () => {
      a = await addMinutesToHold([id], at(12.5)); // press A: the 2nd (last) use, ends at 16
    };
    const b = await addMinutesToHold([id], at(12.5)); // press B: passed its check before A finished
    expect(a!.ok).toBe(true);
    expect(b.ok).toBe(false);
    expect(await end(id)).toBe(16);
    const used = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.hold_add_minutes"));
    expect(used.filter((r) => r.entityId === String(id))).toHaveLength(2);
  });

  it("Z6: a second copy of the same declined notice that read before the first finished: 5 minutes once, one reset", async () => {
    const id = await order();
    h.pause = async () => {
      await holdAfterDecline([id], "dup-z6", at(9));
    };
    await holdAfterDecline([id], "dup-z6", at(9));
    expect(await end(id)).toBe(15);
    const resets = (await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.hold_add_reset"))).filter((r) => (r.after as { solaRef?: string })?.solaRef === "dup-z6");
    expect(resets).toHaveLength(1);
  });

  it("two different declined cards still each add their 5 minutes", async () => {
    const id = await order();
    await holdAfterDecline([id], "card-1", at(9));
    await holdAfterDecline([id], "card-2", at(9.5));
    expect(await end(id)).toBe(20);
  });
});
