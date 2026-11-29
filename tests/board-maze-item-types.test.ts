import { describe, expect, it, vi } from "vitest";

/* Board item (from claude/ecstatic-clarke-x12we8, Nov 29, 2026): New booking's "add-on packs only with a maze" check
   follows Catalog > Item types like the phone does (Phase 4), with the name rule as before when nothing is set. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { isLaserAddon, orderHasMaze, reserveItem } from "@/lib/orders";
import { saveSetting } from "@/lib/settings";

async function setup(names: { maze: string; mazeCat: string; addon: string; addonCat: string }) {
  const [mc] = await db.insert(schema.categories).values({ name: names.mazeCat, active: true }).returning();
  const [ac] = await db.insert(schema.categories).values({ name: names.addonCat, active: true }).returning();
  const [maze] = await db.insert(schema.products).values({ categoryId: mc.id, name: names.maze, priceCents: 40000, quantity: 2, active: true }).returning();
  const [pack] = await db.insert(schema.products).values({ categoryId: ac.id, name: names.addon, priceCents: 9000, quantity: 5, active: true }).returning();
  return { mc, ac, maze, pack };
}
const hold = (productId: number, orderId: number | null, date: string) => reserveItem({ orderId, productId, qty: 1, eventDate: date, channel: "POS", status: "HOLD", holdExpiresAt: new Date(Date.now() + 600_000) } as never);

describe("maze and add-on packs follow Catalog > Item types", () => {
  it("nothing set: the name rule, exactly as before", async () => {
    const x = await setup({ maze: "Inflatable Maze", mazeCat: "Laser Tag", addon: "6 Extra Guns", addonCat: "Laser Tag Add-ons" });
    expect(await isLaserAddon(db, x.pack.id)).toBe(true);
    expect(await isLaserAddon(db, x.maze.id)).toBe(false);
    const alone = await hold(x.pack.id, null, "2027-06-07");
    expect(alone).toMatchObject({ ok: false, reason: "needs_maze" });
    const m = await hold(x.maze.id, null, "2027-06-07");
    expect(m.ok).toBe(true);
    expect(await orderHasMaze(db, (m as { orderId: number }).orderId)).toBe(true);
    expect((await hold(x.pack.id, (m as { orderId: number }).orderId, "2027-06-07")).ok).toBe(true);
  });
  it("renamed in Catalog with Item types set (no 'laser' or 'maze' in the names): the Owner's types decide", async () => {
    const x = await setup({ maze: "Big Fort", mazeCat: "Battle Arenas", addon: "Extra Blasters", addonCat: "Blaster Packs" });
    // before the Owner sets the types, the names say nothing: not an add-on, not a maze
    expect(await isLaserAddon(db, x.pack.id)).toBe(false);
    await saveSetting("itemTypes" as never, JSON.stringify({ categories: { [x.mc.id]: "laser_tag", [x.ac.id]: "laser_addons" }, products: { [x.maze.id]: "maze_six" } }) as never);
    expect(await isLaserAddon(db, x.pack.id)).toBe(true);
    expect((await hold(x.pack.id, null, "2027-06-08"))).toMatchObject({ ok: false, reason: "needs_maze" });
    const m = await hold(x.maze.id, null, "2027-06-08");
    expect(await orderHasMaze(db, (m as { orderId: number }).orderId)).toBe(true);
    expect((await hold(x.pack.id, (m as { orderId: number }).orderId, "2027-06-08")).ok).toBe(true);
    await saveSetting("itemTypes" as never, "" as never);
  });
});
