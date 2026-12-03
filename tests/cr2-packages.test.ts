import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * New plan CR-2 (Complete Rental p5 §4, p8 §5.4; checklist 240-249; plan item 9): packages counted by their contents.
 * "Two packages that share the only maze can't both be booked for the same day." Switch packagesOn, Off = today.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 0, kind: "area" }) }));

import { db, schema } from "@/lib/db";
import { checkBookable, getUsage, usedOn } from "@/lib/availability";
import { createOrderWithItems, editOrderItems, getOrderWithItems, type ReserveResult } from "@/lib/orders";
import { lockStock } from "@/lib/stock-lock";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";
import { packageContentsRule, parsePackageContents, packageDemand } from "@/lib/packages";

let maze = 0;
let house = 0;
let blower = 0;
let partyPack = 0;
let funPack = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Mazes", ivrDigit: 2, sortOrder: 2, active: true }).returning();
  const [h] = await db.insert(schema.categories).values({ name: "Bounce Houses", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [k] = await db.insert(schema.categories).values({ name: "Packages", ivrDigit: 6, sortOrder: 6, active: true }).returning();
  maze = (await db.insert(schema.products).values({ categoryId: c.id, name: "Maze", priceCents: 30000, quantity: 1, active: true }).returning())[0].id;
  house = (await db.insert(schema.products).values({ categoryId: h.id, name: "Bounce House", priceCents: 20000, quantity: 5, active: true }).returning())[0].id;
  blower = (await db.insert(schema.products).values({ categoryId: h.id, name: "Blower", priceCents: 1000, quantity: 10, active: true }).returning())[0].id;
  // the package's own quantity 0 = no limit of its own (its contents decide)
  partyPack = (await db.insert(schema.products).values({ categoryId: k.id, name: "Party Pack", priceCents: 55000, quantity: 0, active: true }).returning())[0].id;
  funPack = (await db.insert(schema.products).values({ categoryId: k.id, name: "Fun Pack", priceCents: 40000, quantity: 5, active: true }).returning())[0].id;
  await saveSetting("packageContents" as never, JSON.stringify({ [partyPack]: { [maze]: 1, [house]: 2 }, [funPack]: { [maze]: 1 } }) as never);
});

const next = (d: string) => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
};
const book = (items: { productId: number; qty: number }[], date: string): Promise<ReserveResult> =>
  createOrderWithItems({ items, eventDate: date, pickupDate: next(date), channel: "POS", status: "CONFIRMED" });
const on = (v: boolean) => saveSetting("packagesOn" as never, v as never);
const dump = (m: Awaited<ReturnType<typeof getUsage>>) => JSON.stringify([...m].sort((a, b) => a[0] - b[0]).map(([k, v]) => [k, [...v].sort()]));

describe("CR-2: packages counted by their contents (packagesOn, Off = today)", () => {
  it("is an Admin switch, Off to start, with an empty contents list and a checked format", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).packagesOn).toBe(false);
    expect((SETTING_DEFAULTS as Record<string, unknown>).packageContents).toBe("");
    expect(configDefs().find((d) => d.key === "packagesOn")?.mode).toBe("edit");
    expect(packageContentsRule("")).toBeNull();
    expect(packageContentsRule('{"40": {"12": 1, "13": 2}}')).toBeNull();
    expect(packageContentsRule("party")).not.toBeNull();
    expect(packageContentsRule('{"40": {"40": 1}}')).not.toBeNull();
    expect(packageContentsRule('{"40": {"41": 1}, "41": {"12": 1}}')).not.toBeNull();
    expect(packageContentsRule('{"40": {"12": 0}}')).not.toBeNull();
    expect([...parsePackageContents('{"5": {"6": 2, "7": 1}}')].map(([k, v]) => [k, [...v]])).toEqual([[5, [[6, 2], [7, 1]]]]);
    expect(parsePackageContents("not json").size).toBe(0);
  });

  it("Off: identical availability and booking results with the contents filled in", async () => {
    await on(false);
    const day = "2027-11-08";
    const before = await getUsage(day, next(day));
    // a package is an ordinary item: its own quantity (0 for the Party Pack, 5 for the Fun Pack)
    expect(await checkBookable(partyPack, 0, day, db, next(day))).toBe(0);
    expect(await checkBookable(funPack, 5, day, db, next(day))).toBe(5);
    expect(await lockStock(db as never, [funPack])).toEqual([funPack]);
    expect((await book([{ productId: funPack, qty: 1 }], day)).ok).toBe(true);
    expect((await book([{ productId: funPack, qty: 1 }], day)).ok).toBe(true);
    expect((await book([{ productId: maze, qty: 1 }], day)).ok).toBe(true);
    const usage = await getUsage(day, next(day));
    expect(usedOn(usage, maze, day)).toBe(1);
    expect(usedOn(usage, funPack, day)).toBe(2);
    expect(before.size).toBe(0);
    // the same with the contents emptied
    await saveSetting("packageContents" as never, "" as never);
    expect(dump(await getUsage(day, next(day)))).toBe(dump(usage));
    await saveSetting("packageContents" as never, JSON.stringify({ [partyPack]: { [maze]: 1, [house]: 2 }, [funPack]: { [maze]: 1 } }) as never);
    expect(dump(await getUsage(day, next(day)))).toBe(dump(usage));
  });

  it("On: two packages that share the only maze, one wins on a day, the other is refused with the reason", async () => {
    await on(true);
    const day = "2027-11-10";
    expect(await checkBookable(partyPack, 0, day, db, next(day))).toBe(1);
    expect(await checkBookable(funPack, 5, day, db, next(day))).toBe(1);
    const first = await book([{ productId: partyPack, qty: 1 }], day);
    expect(first.ok).toBe(true);
    const second = await book([{ productId: funPack, qty: 1 }], day);
    expect(second.ok === false && second.reason === "unavailable" && second.message).toBe("No maze free on Nov 10");
    // the maze and the two houses show as used; the package is charged its own price only
    const usage = await getUsage(day, next(day));
    expect(usedOn(usage, maze, day)).toBe(1);
    expect(usedOn(usage, house, day)).toBe(2);
    expect(usage.get(maze)?.get(day)?.package).toBe(1);
    if (!first.ok) throw new Error("not booked");
    const o = await getOrderWithItems(first.orderId);
    expect(o?.items.map((i) => [i.productId, i.qty, i.unitPriceCents])).toEqual([[partyPack, 1, 55000]]);
    // the pickup day frees the maze, like any item
    expect(await checkBookable(funPack, 5, next(day), db, next(next(day)))).toBe(1);
  });

  it("On: both packages fit on different days", async () => {
    await on(true);
    expect((await book([{ productId: partyPack, qty: 1 }], "2027-11-15")).ok).toBe(true);
    expect((await book([{ productId: funPack, qty: 1 }], "2027-11-16")).ok).toBe(true);
  });

  it("On: a package and a direct booking of the maze, one wins (either way round)", async () => {
    await on(true);
    expect((await book([{ productId: maze, qty: 1 }], "2027-11-17")).ok).toBe(true);
    const r = await book([{ productId: partyPack, qty: 1 }], "2027-11-17");
    expect(r.ok === false && r.reason === "unavailable" && r.message).toBe("No maze free on Nov 17");
    expect((await book([{ productId: funPack, qty: 1 }], "2027-11-18")).ok).toBe(true);
    expect(await checkBookable(maze, 1, "2027-11-18", db, "2027-11-19")).toBe(0);
    expect((await book([{ productId: maze, qty: 1 }], "2027-11-18")).ok).toBe(false);
  });

  it("On: two packages in one booking that need the one maze are refused whole; an edit that would do it is rolled back", async () => {
    await on(true);
    const r = await book([{ productId: partyPack, qty: 1 }, { productId: funPack, qty: 1 }], "2027-11-22");
    expect(r.ok).toBe(false);
    expect(usedOn(await getUsage("2027-11-22", "2027-11-23"), house, "2027-11-22")).toBe(0);
    const a = await book([{ productId: funPack, qty: 1 }], "2027-11-23");
    if (!a.ok) throw new Error("not booked");
    const e = await editOrderItems(a.orderId, { items: [{ productId: funPack, qty: 2 }], eventDate: "2027-11-23", pickupDate: "2027-11-24" });
    expect(e.ok === false && e.reason === "unavailable" && e.message).toBe("Not enough maze free on Nov 23 (1 free, 2 needed)");
    expect(usedOn(await getUsage("2027-11-23", "2027-11-24"), funPack, "2027-11-23")).toBe(1);
  });

  it("On: the contents are locked with the package, in id order; the package's own quantity caps it when above 0", async () => {
    await on(true);
    expect(await lockStock(db as never, [partyPack])).toEqual([maze, house, partyPack].sort((a, b) => a - b));
    expect(await lockStock(db as never, [blower])).toEqual([blower]);
    // own quantity 1 now caps the Fun Pack even where the maze would allow more
    await saveSetting("packageContents" as never, JSON.stringify({ [partyPack]: { [maze]: 1, [house]: 2 }, [funPack]: { [house]: 1 } }) as never);
    await db.update(schema.products).set({ quantity: 1 }).where((await import("drizzle-orm")).eq(schema.products.id, funPack));
    expect(await checkBookable(funPack, 1, "2027-11-29", db, "2027-11-30")).toBe(1);
    await db.update(schema.products).set({ quantity: 0 }).where((await import("drizzle-orm")).eq(schema.products.id, funPack));
    expect(await checkBookable(funPack, 0, "2027-11-29", db, "2027-11-30")).toBe(5);
    await saveSetting("packageContents" as never, JSON.stringify({ [partyPack]: { [maze]: 1, [house]: 2 }, [funPack]: { [maze]: 1 } }) as never);
    await db.update(schema.products).set({ quantity: 5 }).where((await import("drizzle-orm")).eq(schema.products.id, funPack));
  });

  it("Packages and accessory stock both On: nothing counted twice", async () => {
    await on(true);
    await saveSetting("accessoryStockCheck" as never, true as never);
    // every house needs a blower; the Owner also listed the Party Pack itself as needing 2 blowers
    await saveSetting("accessoryNeeds" as never, JSON.stringify({ [house]: [{ accessoryProductId: blower, qtyPerUnit: 1 }], [partyPack]: [{ accessoryProductId: blower, qtyPerUnit: 2 }] }) as never);
    const day = "2027-12-06";
    expect([...packageDemand(partyPack, parsePackageContents({ [partyPack]: { [maze]: 1, [house]: 2 } }), new Map([[house, [{ accessoryProductId: blower, qtyPerUnit: 1 }]]]))]).toEqual([[maze, 1], [house, 2], [blower, 2]]);
    expect((await book([{ productId: partyPack, qty: 1 }], day)).ok).toBe(true);
    const usage = await getUsage(day, day);
    expect(usedOn(usage, maze, day)).toBe(1);
    expect(usedOn(usage, house, day)).toBe(2);
    expect(usedOn(usage, blower, day)).toBe(2); // not 4: the two ways of saying it are the same two blowers
    // without the package's own accessory entry: still 2 blowers (from the houses inside it)
    await saveSetting("accessoryNeeds" as never, JSON.stringify({ [house]: [{ accessoryProductId: blower, qtyPerUnit: 1 }] }) as never);
    expect(usedOn(await getUsage(day, day), blower, day)).toBe(2);
    // a direct house booking adds its own blower, once
    expect((await book([{ productId: house, qty: 1 }], day)).ok).toBe(true);
    const u2 = await getUsage(day, day);
    expect(usedOn(u2, house, day)).toBe(3);
    expect(usedOn(u2, blower, day)).toBe(3);
    // the accessory switch Off: the package takes no blowers, the houses still count
    await saveSetting("accessoryStockCheck" as never, false as never);
    expect(usedOn(await getUsage(day, day), blower, day)).toBe(0);
    expect(usedOn(await getUsage(day, day), house, day)).toBe(3);
    // the package switch Off, accessory On: the package takes nothing, only the direct house and its blower
    await on(false);
    await saveSetting("accessoryStockCheck" as never, true as never);
    const u3 = await getUsage(day, day);
    expect(usedOn(u3, house, day)).toBe(1);
    expect(usedOn(u3, blower, day)).toBe(1);
    expect(usedOn(u3, maze, day)).toBe(0);
    await saveSetting("accessoryStockCheck" as never, false as never);
  });
});
