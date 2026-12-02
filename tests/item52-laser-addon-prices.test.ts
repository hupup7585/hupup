import { describe, expect, it, vi } from "vitest";

/*
 * New plan item 52 (Abraham, Dec 2, 2026, 1:34 AM ET): Catalog, each laser tag add-on. "Only with a maze" On/Off and
 * each add-on's price with a maze and without one. Nothing set = exactly as before.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { LASER_ADDONS_GROUP, laserAddonPrices, reserveItem } from "@/lib/orders";
import { saveSetting } from "@/lib/settings";
import { addonsNeedMaze, parseAddonRules } from "@/lib/laser-addon-rules";

async function setup() {
  const [lc] = await db.insert(schema.categories).values({ name: "Laser Tag", active: true }).returning();
  const [ac] = await db.insert(schema.categories).values({ name: LASER_ADDONS_GROUP, active: true }).returning();
  const [maze] = await db.insert(schema.products).values({ categoryId: lc.id, name: "Inflatable Maze with 6 Laser Guns", priceCents: 15000, quantity: 2, active: true }).returning();
  await db.insert(schema.products).values({ categoryId: lc.id, name: "6 Laser Guns", priceCents: 5500, quantity: 2, active: true });
  const [pack] = await db.insert(schema.products).values({ categoryId: ac.id, name: "6-Pack Laser Guns", priceCents: 3750, quantity: 5, active: true }).returning();
  return { maze, pack };
}
const row = (key: number, p: { id: number; name: string; priceCents: number }, cat: string) => ({ key, name: p.name, cat, priceCents: p.priceCents, productId: p.id });

describe("item 52: laser tag add-on prices and the maze rule", () => {
  it("prices: nothing set = as before; the Owner's prices with and without a maze", async () => {
    const x = await setup();
    const withMaze = () => laserAddonPrices(db, [row(1, x.maze, "Laser Tag"), row(2, x.pack, LASER_ADDONS_GROUP)], false);
    const alone = () => laserAddonPrices(db, [row(2, x.pack, LASER_ADDONS_GROUP)], false);
    expect((await withMaze()).get(2)).toBe(3750);
    expect((await alone()).get(2)).toBe(5500); // the guns-only 6 set's price, as before
    await saveSetting("laserAddonPriceRules" as never, JSON.stringify({ [x.pack.id]: { withMaze: 3000, noMaze: 5000 } }) as never);
    expect((await withMaze()).get(2)).toBe(3000);
    expect((await alone()).get(2)).toBe(5000);
    await saveSetting("laserAddonPriceRules" as never, JSON.stringify({ [x.pack.id]: { noMaze: 4800 } }) as never);
    expect((await withMaze()).get(2)).toBe(3750);
    expect((await alone()).get(2)).toBe(4800);
    await saveSetting("laserAddonPriceRules" as never, "" as never);
  });

  it("the maze rule: On (as before) refuses a pack alone; Off lets it be booked", async () => {
    const x = await setup();
    const hold = () => reserveItem({ orderId: null, productId: x.pack.id, qty: 1, eventDate: "2027-06-15", channel: "POS", status: "HOLD", holdExpiresAt: new Date(Date.now() + 600_000) } as never);
    expect(await addonsNeedMaze(db as never)).toBe(true);
    expect(await hold()).toMatchObject({ ok: false, reason: "needs_maze" });
    await saveSetting("laserAddonsMazeOnly" as never, false as never);
    expect(await addonsNeedMaze(db as never)).toBe(false);
    expect((await hold()).ok).toBe(true);
    await saveSetting("laserAddonsMazeOnly" as never, true as never);
  });

  it("odd saved prices are left out; the Catalog block has Undo", () => {
    expect(parseAddonRules(JSON.stringify({ "5": { withMaze: 100, noMaze: -1 }, x: { withMaze: 1 }, "7": {} }))).toEqual({ "5": { withMaze: 100 } });
    expect(parseAddonRules("nope")).toEqual({});
    const block = readFileSync("src/app/admin/(app)/catalog/LaserAddonsBlock.tsx", "utf8");
    expect(block).toContain("undoLaserAddonsAction");
    expect(block).toContain("laserAddonsMazeOnly");
  });
});

describe("item 52 audit: odd saved values never break pricing", () => {
  it("parseAddonRules drops bad keys and values and keeps good ones", () => {
    expect(parseAddonRules(undefined)).toEqual({});
    expect(parseAddonRules("")).toEqual({});
    expect(parseAddonRules("   ")).toEqual({});
    expect(parseAddonRules("{not json")).toEqual({});
    expect(parseAddonRules("[1,2]")).toEqual({});
    expect(parseAddonRules([{ withMaze: 100 }])).toEqual({});
    expect(parseAddonRules(42)).toEqual({});
    expect(
      parseAddonRules({
        abc: { withMaze: 100 },
        "-1": { withMaze: 100 },
        "7": { withMaze: -5, noMaze: 1_000_001 },
        "8": { withMaze: 12.5 },
        "9": { withMaze: "3000" },
        "10": null,
        "11": { noMaze: 0 },
        "12": { withMaze: 1_000_000, noMaze: 2500 },
      }),
    ).toEqual({ "11": { noMaze: 0 }, "12": { withMaze: 1_000_000, noMaze: 2500 } });
    expect(parseAddonRules(JSON.stringify({ 5: { withMaze: 3000 } }))).toEqual({ "5": { withMaze: 3000 } });
  });

  it("addonsNeedMaze: On unless saved as false or \"false\"", async () => {
    expect(await addonsNeedMaze(db)).toBe(true);
    await saveSetting("laserAddonsMazeOnly" as never, "false" as never);
    expect(await addonsNeedMaze(db)).toBe(false);
    await saveSetting("laserAddonsMazeOnly" as never, false as never);
    expect(await addonsNeedMaze(db)).toBe(false);
    await saveSetting("laserAddonsMazeOnly" as never, true as never);
    expect(await addonsNeedMaze(db)).toBe(true);
    await saveSetting("laserAddonsMazeOnly" as never, "" as never);
    expect(await addonsNeedMaze(db)).toBe(true);
  });
});
