import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Main proof 4 (Dec 3, 2026), checklist A259 (Complete Rental Appendix A p32, "Shortage threshold / allow overbooking"),
 * Main's question Q-3 / difference D-3. Every option built behind overbookingMode: "never" (the default, today),
 * "owner" and "staff", with the Owner's item list overbookItems ("item number: extra units").
 */
const who = vi.hoisted(() => ({ role: "owner" as string }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: who.role, name: "Staff" }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 0, kind: "area" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createOrderWithItems } from "@/lib/orders";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { CHOICE_INFO } from "@/lib/choice-info";
import { overbookExtras, overbookItemsRule, overbookMode, parseOverbookItems, roleMayOverbook } from "@/lib/overbooking";
import { availabilityFor } from "@/app/admin/(app)/pos/actions";

let tent = 0;
let other = 0;
const DAY = "2027-05-11"; // a Tuesday
const book = (productId: number, qty: number, opts: { channel?: "POS" | "PHONE"; role?: string | null } = {}) =>
  createOrderWithItems({ items: [{ productId, qty }], eventDate: DAY, pickupDate: "2027-05-12", channel: opts.channel ?? "POS", status: "CONFIRMED", overbookRole: opts.role ?? null });
const set = async (mode: string, items: string) => {
  await saveSetting("overbookingMode" as never, mode as never);
  await saveSetting("overbookItems" as never, items as never);
};

beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Tents", sortOrder: 1, active: true }).returning();
  tent = (await db.insert(schema.products).values({ categoryId: c.id, name: "Party Tent", priceCents: 30000, quantity: 1, active: true }).returning())[0].id;
  other = (await db.insert(schema.products).values({ categoryId: c.id, name: "Small Tent", priceCents: 10000, quantity: 1, active: true }).returning())[0].id;
  // the only Party Tent and the only Small Tent are booked
  expect((await book(tent, 1)).ok).toBe(true);
  expect((await book(other, 1)).ok).toBe(true);
});

describe("A259: booking beyond stock to sub-rent (overbookingMode, never = today)", () => {
  it("starts at never with no items; every choice has a label; the list format is checked", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).overbookingMode).toBe("never");
    expect((SETTING_DEFAULTS as Record<string, unknown>).overbookItems).toBe("");
    expect(configDef("overbookingMode")?.choices).toEqual(["never", "owner", "staff"]);
    expect(Object.keys(CHOICE_INFO.overbookingMode)).toEqual(["never", "owner", "staff"]);
    expect(overbookMode("anything")).toBe("never");
    expect([...parseOverbookItems("12: 2\nbad\n13:1")]).toEqual([[12, 2], [13, 1]]);
    expect(overbookItemsRule("12: 2\n13: 1")).toBeNull();
    expect(overbookItemsRule("twelve")).toMatch(/item number/);
    expect([roleMayOverbook("never", "owner"), roleMayOverbook("owner", "owner"), roleMayOverbook("owner", "secretary"), roleMayOverbook("staff", "secretary"), roleMayOverbook("staff", "delivery")]).toEqual([false, true, false, true, false]);
  });

  it("never (today): no booking goes beyond stock, even for the Owner with the item listed", async () => {
    await set("never", `${tent}: 2`);
    const r = await book(tent, 1, { role: "owner" });
    expect(r.ok).toBe(false);
    expect(overbookExtras({ overbookingMode: "never", overbookItems: `${tent}: 2` }, "owner").size).toBe(0);
  });

  it("owner: the Owner on New Booking may book a listed item beyond stock up to its extra units; logged with the units short", async () => {
    await set("owner", `${tent}: 1`);
    try {
      expect((await book(tent, 1, { role: "secretary" })).ok).toBe(false); // not the Owner
      expect((await book(other, 1, { role: "owner" })).ok).toBe(false); // not on the list
      expect((await book(tent, 1, { channel: "PHONE", role: "owner" })).ok).toBe(false); // the phone never overbooks
      const r = await book(tent, 1, { role: "owner" });
      expect(r.ok).toBe(true);
      const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.overbooked"));
      expect(log.find((l) => r.ok && l.entityId === String(r.orderId))?.after).toMatchObject({ productId: tent, short: 1 });
      expect((await book(tent, 1, { role: "owner" })).ok).toBe(false); // the 1 extra unit is used up
    } finally {
      await set("never", "");
    }
  });

  it("staff: the Secretary may too; New Booking's number includes the extra units only while allowed", async () => {
    who.role = "secretary";
    const before = await availabilityFor(DAY);
    expect(before[other]).toBe(0); // never: today's number
    await set("staff", `${other}: 1`);
    try {
      expect((await availabilityFor(DAY))[other]).toBe(1);
      const r = await book(other, 1, { role: "secretary" });
      expect(r.ok).toBe(true);
      expect((await availabilityFor(DAY))[other]).toBe(0);
      who.role = "delivery";
      expect((await availabilityFor(DAY))[other]).toBe(0);
    } finally {
      await set("never", "");
      who.role = "owner";
    }
  });

  it("New Booking passes the staff role, and shows the sub-rent note only when extras are allowed", () => {
    expect(readFileSync("src/app/admin/(app)/pos/actions.ts", "utf8")).toContain("overbookRole: session.role");
    expect(readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8")).toContain("data-pos-subrent");
  });
});
