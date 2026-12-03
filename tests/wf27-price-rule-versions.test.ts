import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * New plan WF-27 (Website-First p7 §6, plan item 16, Dec 3, 2026): versioned price rules stored on each line.
 * Acceptance: "An order shows 'priced by rule Laser add-on v3'; changing the rule makes v4 and the old order still says v3."
 * Switch priceRuleVersionsOn, Off by default (nothing recorded). Migration 0170 (order_items.price_rule).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async (address: string | null) => (!address ? { ok: false, reason: "no_address" } : /monroe/i.test(address) ? { ok: true, zone: "Monroe", feeCents: 1500, kind: "area" } : { ok: false, reason: "outside" }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createOrderWithItems, LASER_ADDONS_GROUP, refreshOrderTotals } from "@/lib/orders";
import { ensurePriced } from "@/lib/order-pricing";
import { currentRuleVersion, LASER_ADDONS_GROUP_NAME, ruleFor, ruleVersions } from "@/lib/price-rules";
import { priceTrace } from "@/lib/price-trace";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

let maze = 0;
let pack = 0;
let castle = 0;
let n = 0;
const ADDRESS = "12 Forest Road, Monroe, NY 10950";

/** The Owner changes the add-on's price with a maze (Catalog, laserAddonPriceRules). */
async function setAddonPrice(cents: number) {
  await saveSetting("laserAddonPriceRules" as never, JSON.stringify({ [String(pack)]: { withMaze: cents } }) as never);
}

beforeAll(async () => {
  const [laser] = await db.insert(schema.categories).values({ name: "Laser Tag", sortOrder: 1 }).returning();
  const [addons] = await db.insert(schema.categories).values({ name: LASER_ADDONS_GROUP, sortOrder: 2 }).returning();
  const [houses] = await db.insert(schema.categories).values({ name: "Rule Castles", sortOrder: 3 }).returning();
  maze = (await db.insert(schema.products).values({ categoryId: laser.id, name: "Laser Maze with 6 Laser Guns", priceCents: 35000, quantity: 10, active: true }).returning())[0].id;
  pack = (await db.insert(schema.products).values({ categoryId: addons.id, name: "Additional 6-pack", priceCents: 7500, quantity: 10, active: true }).returning())[0].id;
  castle = (await db.insert(schema.products).values({ categoryId: houses.id, name: "Rule Castle", priceCents: 20000, quantity: 10, active: true }).returning())[0].id;
});

async function booking(items: { productId: number; qty: number }[], status: "PENDING_PAYMENT" | "CONFIRMED" = "PENDING_PAYMENT") {
  n++;
  const r = await createOrderWithItems({ items, eventDate: `2027-10-${String(10 + n).padStart(2, "0")}`, channel: "POS", status, customer: { name: "Rule Customer", phone: `+1845555${String(6000 + n)}`, address: ADDRESS } });
  if (!r.ok) throw new Error(JSON.stringify(r));
  await ensurePriced(r.orderId);
  return r.orderId;
}
const lines = async (id: number) => db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id)).orderBy(schema.orderItems.id);

describe("WF-27 the switch and the migration", () => {
  it("priceRuleVersionsOn is Off by default and listed in All Settings", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).priceRuleVersionsOn).toBe(false);
    expect(configDef("priceRuleVersionsOn")).toBeTruthy();
  });
  it("migration 0170 only adds a column, if it is not there", () => {
    const m = readFileSync("drizzle/0170_line_price_rule.sql", "utf8");
    expect(m).toContain('ADD COLUMN IF NOT EXISTS "price_rule" jsonb');
    expect(m).not.toMatch(/\bDROP\b|\bDELETE\b|\bTRUNCATE\b|\bUPDATE\b/i);
    const j = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")).entries as { tag: string; when: number }[];
    expect(j.find((e) => e.tag === "0170_line_price_rule")?.when).toBe(1796271470460);
  });
  it("the laser add-on group name matches the one pricing uses", () => {
    expect(LASER_ADDONS_GROUP_NAME).toBe(LASER_ADDONS_GROUP);
    expect(ruleFor({ productId: 1, productName: "x", category: LASER_ADDONS_GROUP }).name).toBe("Laser add-on");
    expect(ruleFor({ productId: 9, productName: "Castle", category: "Bounce Houses" })).toEqual({ id: "catalog:9", name: "Catalog price: Castle" });
    expect(ruleFor({ productId: 3, productName: "Boat", category: "Paddle Boats" }).id).toBe("paddleBoat");
  });
  it("Off: nothing is recorded on the lines", async () => {
    const id = await booking([{ productId: castle, qty: 1 }]);
    expect((await lines(id)).every((l) => l.priceRule === null)).toBe(true);
  });
});

describe("WF-27 an order says 'priced by rule Laser add-on v3'; changing the rule makes v4 and the old order still says v3", () => {
  it("versions go up with each change and each line keeps its own", async () => {
    await saveSetting("priceRuleVersionsOn" as never, true as never);
    await saveSetting("priceTraceOn" as never, true as never);
    try {
      // v1, v2, v3 of the Laser add-on rule
      await setAddonPrice(7000);
      expect(await currentRuleVersion(db as never, "laserAddon", "Laser add-on")).toBe(1);
      expect(await currentRuleVersion(db as never, "laserAddon", "Laser add-on")).toBe(1); // no change, no new version
      await setAddonPrice(7200);
      expect(await currentRuleVersion(db as never, "laserAddon", "Laser add-on")).toBe(2);
      await setAddonPrice(7400);
      // an order priced now: its add-on line is priced by v3
      const old = await booking([{ productId: maze, qty: 1 }, { productId: pack, qty: 1 }], "CONFIRMED");
      const ls = await lines(old);
      const addon = ls.find((l) => l.productId === pack)!;
      expect(addon.unitPriceCents).toBe(7400);
      expect(addon.priceRule).toMatchObject({ id: "laserAddon", name: "Laser add-on", version: 3, unitCents: 7400 });
      expect(ls.find((l) => l.productId === maze)!.priceRule).toMatchObject({ id: "laserSet", version: 1 });
      const trace = (await priceTrace(old))!;
      expect(trace.find((s) => s.step.includes("Additional 6-pack"))!.rule).toContain("priced by rule Laser add-on v3");

      // the Owner changes the rule: v4; a new order says v4
      await setAddonPrice(7600);
      const fresh = await booking([{ productId: maze, qty: 1 }, { productId: pack, qty: 1 }]);
      expect((await lines(fresh)).find((l) => l.productId === pack)!.priceRule).toMatchObject({ version: 4, unitCents: 7600 });
      // the old order, confirmed with its prices kept (WF-35), still says v3, even when its totals are worked out again
      await saveSetting("lockLinePricesWhenConfirmed" as never, true as never);
      await refreshOrderTotals(old);
      const again = (await lines(old)).find((l) => l.productId === pack)!;
      expect(again.unitPriceCents).toBe(7400);
      expect(again.priceRule).toMatchObject({ version: 3 });
      expect((await priceTrace(old))!.find((s) => s.step.includes("Additional 6-pack"))!.rule).toContain("Laser add-on v3");
      expect((await ruleVersions(db as never, "laserAddon")).map((v) => v.v)).toEqual([1, 2, 3, 4]);
    } finally {
      await saveSetting("priceRuleVersionsOn" as never, false as never);
      await saveSetting("lockLinePricesWhenConfirmed" as never, false as never);
    }
  });

  it("a catalog price change is a new version of that item's catalog rule", async () => {
    await saveSetting("priceRuleVersionsOn" as never, true as never);
    try {
      const a = await booking([{ productId: castle, qty: 1 }]);
      const v1 = (await lines(a))[0].priceRule!;
      expect(v1).toMatchObject({ id: `catalog:${castle}`, name: "Catalog price: Rule Castle", unitCents: 20000 });
      await db.update(schema.products).set({ priceCents: 21000 }).where(eq(schema.products.id, castle));
      const b = await booking([{ productId: castle, qty: 1 }]);
      expect((await lines(b))[0].priceRule).toMatchObject({ version: v1.version + 1, unitCents: 21000 });
      expect((await lines(a))[0].priceRule).toMatchObject({ version: v1.version });
    } finally {
      await saveSetting("priceRuleVersionsOn" as never, false as never);
    }
  });
});
