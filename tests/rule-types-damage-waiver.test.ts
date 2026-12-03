import { describe, expect, it, vi } from "vitest";

/* Main plan row 24, WF-33 / CR-14 damage waiver (Abraham approved Dec 3, 2026, 1:39 PM ET): a waiver that charges the
   customer stays Off and Owner-only; its customer-facing line name is a draft (wording) and no line is added until it
   is approved. Off (default) = no waiver line, as today. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { createOrderWithItems } from "@/lib/orders";
import { configDef } from "@/lib/config-registry";
import { delegable } from "@/lib/setting-change-roles";
import { waiverLine, waiverPercent } from "@/lib/rule-types/damage-waiver";

const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
let n = 0;
async function book() {
  n++;
  const [c] = await db.insert(schema.categories).values({ name: `Waiver ${n}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Waiver Castle ${n}`, priceCents: 20000, quantity: 1, active: true }).returning();
  const r = await createOrderWithItems({ items: [{ productId: p.id, qty: 1 }], eventDate: "2031-06-02", channel: "POS", status: "PENDING_PAYMENT" });
  if (!r.ok) throw new Error(JSON.stringify(r));
  const o = (await db.select().from(schema.orders).where(eq(schema.orders.id, r.orderId)))[0];
  const lines = (await db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, r.orderId))).map((s) => [s.name, s.amountCents, s.taxable]);
  return { lines, servicesCents: o.servicesCents };
}

describe("damage waiver rule type", () => {
  it("Off by default, Owner only (Payments, never handed to other roles), the line name is customer wording", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.damageWaiverOn, d.damageWaiverPercent, d.damageWaiverLineName]).toEqual([false, "", ""]);
    expect(configDef("damageWaiverOn")?.group).toBe("Payments");
    expect(delegable(configDef("damageWaiverOn"))).toBe(false);
    expect(configDef("damageWaiverLineName")?.wording).toBe(true);
  });
  it("the percent and the line", () => {
    expect([waiverPercent("8"), waiverPercent("8.5%"), waiverPercent("0"), waiverPercent("60"), waiverPercent("")]).toEqual([8, 8.5, null, null, null]);
    expect(waiverLine({ damageWaiverOn: true, damageWaiverPercent: "8", damageWaiverLineName: "" }, 20000)).toBeNull(); // no approved words
    expect(waiverLine({ damageWaiverOn: false, damageWaiverPercent: "8", damageWaiverLineName: "Damage Waiver" }, 20000)).toBeNull();
    expect(waiverLine({ damageWaiverOn: true, damageWaiverPercent: "8", damageWaiverLineName: "Damage Waiver" }, 20000)).toEqual({ name: "Damage Waiver", amountCents: 1600, taxable: true });
    expect(waiverLine({ damageWaiverOn: true, damageWaiverPercent: "8", damageWaiverLineName: "Damage Waiver", damageWaiverTaxed: false }, 20000)?.taxable).toBe(false);
  });
  it("on New Booking orders: Off = none; On without approved words = none; On with words = one line", async () => {
    await set("damageWaiverPercent", "8");
    expect(await book()).toEqual({ lines: [], servicesCents: 0 });
    await set("damageWaiverOn", true);
    expect(await book()).toEqual({ lines: [], servicesCents: 0 });
    await set("damageWaiverLineName", "Damage Waiver");
    expect(await book()).toEqual({ lines: [["Damage Waiver", 1600, true]], servicesCents: 1600 });
    await set("damageWaiverOn", false);
    expect(await book()).toEqual({ lines: [], servicesCents: 0 });
  });
});
