import { describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30 03:00 Z5 / Z6 (Y5 rest). Z5: press B passes the "add 3 minutes" check (last use), press A then
 * finishes completely; B must not add 3 more (the button used 3 times, over Abraham's limit of 2). Z6: the declined
 * notice for one Sola reference adds 5 minutes once, also when the copies come one after another.
 */
const h = vi.hoisted(() => ({ during: null as null | (() => Promise<unknown>) }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/payments-closed", async (orig) => ({
  ...(await orig<typeof import("@/lib/payments-closed")>()),
  // runs the other press in the middle of this one (once), to force the order of the race
  refusedWindowEnd: async () => {
    const f = h.during;
    h.during = null;
    if (f) await f();
    return null;
  },
}));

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

describe("Z5 / Z6: timer races, one after another", () => {
  it("Z5: press A finishes while press B is past its check: added once", async () => {
    const id = await order();
    await keepHoldWhileActive([id], at(0));
    expect((await addMinutesToHold([id], at(9))).ok).toBe(true); // 1st use, ends 13
    let a: { ok: boolean } | null = null;
    h.during = async () => (a = await addMinutesToHold([id], at(12.5)));
    const b = await addMinutesToHold([id], at(12.5));
    expect([a!.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(await end(id)).toBe(16);
  });
  it("Z6: the same declined notice twice, one after another: 5 minutes once", async () => {
    const id = await order();
    await holdAfterDecline([id], "z6-1", at(9));
    await holdAfterDecline([id], "z6-1", at(9.1));
    expect(await end(id)).toBe(15);
    const resets = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.hold_add_reset"));
    expect(resets.filter((r) => (r.after as { solaRef?: string }).solaRef === "z6-1")).toHaveLength(1);
  });
  it("Z6: a second copy that comes while the first is still working adds nothing", async () => {
    const id = await order();
    h.during = () => holdAfterDecline([id], "z6-2", at(9));
    await holdAfterDecline([id], "z6-2", at(9));
    expect(await end(id)).toBe(15);
  });
});
