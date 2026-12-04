import { beforeAll, describe, expect, it, vi } from "vitest";

/* Admin idea #10 (Abraham, Dec 4, 2026): season rules. Switch seasonRulesOn, Off = today (nothing closed by date). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { checkBookable, getUsage, usedOn } from "@/lib/availability";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";
import { closedOn, parseSeasonRules, seasonConflicts, seasonRulesRule } from "@/lib/season-rules";

let boat = 0, house = 0, kayak = 0, boatsCat = 0;
beforeAll(async () => {
  const [b] = await db.insert(schema.categories).values({ name: "Paddle Boats", ivrDigit: 3, sortOrder: 3, active: true }).returning();
  const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  boatsCat = b.id;
  boat = (await db.insert(schema.products).values({ categoryId: b.id, name: "Paddle Boat", priceCents: 6000, quantity: 2, active: true }).returning())[0].id;
  kayak = (await db.insert(schema.products).values({ categoryId: b.id, name: "Kayak", priceCents: 5000, quantity: 1, active: true }).returning())[0].id;
  house = (await db.insert(schema.products).values({ categoryId: c.id, name: "Bounce House", priceCents: 20000, quantity: 1, active: true }).returning())[0].id;
});

describe("Admin idea #10: season rules", () => {
  it("Off to start, shown in Admin with a check and an explanation", () => {
    expect(SETTING_DEFAULTS.seasonRulesOn).toBe(false);
    expect(SETTING_DEFAULTS.seasonRules).toBe("");
    expect(configDef("seasonRulesOn")!.type).toBe("bool");
    expect((CONFIG_EXPLANATIONS as Record<string, { what: string }>).seasonRules.what).toMatch(/every year/);
  });
  it("reads item, category, yearly and one-time rules; refuses bad lines", () => {
    const r = parseSeasonRules("12: 11-15 to 04-01\nc:3: 12-01 to 02-28\n7: 2027-01-04 to 2027-02-28\nbad line\n8: 13-01 to 02-01");
    expect(r.map((x) => [x.target, x.yearly])).toEqual([[{ item: 12 }, true], [{ category: 3 }, true], [{ item: 7 }, false]]);
    expect(seasonRulesRule("12: 11-15 to 04-01")).toBeNull();
    expect(seasonRulesRule("12: 11-15 to 04-01\nnonsense")).toMatch(/"nonsense"/);
    expect(seasonRulesRule("")).toBeNull();
  });
  it("a yearly range crosses the new year; a one-time range does not repeat", () => {
    const [w, once] = parseSeasonRules("1: 11-15 to 04-01\n1: 2027-01-04 to 2027-01-10");
    expect(closedOn(w, "2026-12-25")).toBe(true);
    expect(closedOn(w, "2027-03-31")).toBe(true);
    expect(closedOn(w, "2027-04-02")).toBe(false);
    expect(closedOn(w, "2027-07-04")).toBe(false);
    expect(closedOn(once, "2027-01-05")).toBe(true);
    expect(closedOn(once, "2028-01-05")).toBe(false);
  });
  it("Off: nothing closes; On: the item and the whole category are not bookable on closed days only", async () => {
    await saveSetting("seasonRules" as never, `${house}: 2027-01-04 to 2027-01-10\nc:${boatsCat}: 11-15 to 04-01` as never);
    expect(usedOn(await getUsage("2027-01-05", "2027-01-05"), boat, "2027-01-05")).toBe(0);
    expect(await checkBookable(boat, 1, "2027-01-05")).toBeGreaterThan(0);
    await saveSetting("seasonRulesOn" as never, true as never);
    expect(await checkBookable(boat, 1, "2027-01-05")).toBe(0);
    expect(await checkBookable(kayak, 1, "2027-01-05")).toBe(0);
    expect(await checkBookable(house, 1, "2027-01-05")).toBe(0);
    expect(await checkBookable(house, 1, "2027-01-12")).toBeGreaterThan(0);
    expect(await checkBookable(boat, 1, "2027-05-10")).toBeGreaterThan(0);
    const u = await getUsage("2027-01-05", "2027-01-05", [house]);
    expect(u.get(house)!.get("2027-01-05")!.season).toBe(true);
    await saveSetting("seasonRulesOn" as never, false as never);
    expect(await checkBookable(boat, 1, "2027-01-05")).toBeGreaterThan(0);
  });
  it("bookings already made on closed days are listed, never changed", async () => {
    const [o] = await db.insert(schema.orders).values({ channel: "ADMIN", eventDate: "2027-01-06", pickupDate: "2027-01-07", status: "CONFIRMED", subtotalCents: 20000, totalCents: 20000 } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: house, qty: 1, unitPriceCents: 20000 } as never);
    const c = await seasonConflicts(db, "2027-01-01", "2027-01-31");
    expect(c).toEqual([{ orderId: o.id, productId: house, day: "2027-01-06" }]);
    const [same] = await db.select().from(schema.orders).where((await import("drizzle-orm")).eq(schema.orders.id, o.id));
    expect(same.status).toBe("CONFIRMED");
  });
});
