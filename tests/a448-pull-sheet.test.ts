import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Abraham's list (Dec 3, 2026, 2:52 PM ET), Admin pull sheets: A448 A449 A451 A453 A454 A455 A456 A457 A459 A462 A577
   A579 A769. pullSheetOn Off = no page. Nothing changes an order, money or stock. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as P from "@/lib/pull-sheet";

const DAY = "2027-07-05";
const who = { userId: 1 };
let n = 0;
async function setup() {
  n++;
  const [cat] = await db.insert(schema.categories).values({ name: "Bounce Houses", slug: `bh-${Math.random()}` } as never).returning();
  const [castle] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 10000, quantity: 5 } as never).returning();
  const [u] = await db.insert(schema.adminUsers).values({ name: "Driver P", phone: `+1845555077${n}`, role: "delivery", active: true } as never).returning();
  const [out] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: DAY, pickupDate: "2027-07-06", deliveryTime: "9:00 AM", subtotalCents: 20000, totalCents: 20000, deliveryDriverId: u.id } as never).returning();
  const [back] = await db.insert(schema.orders).values({ status: "PICKED_UP", channel: "PHONE", eventDate: "2027-07-04", pickupDate: DAY, subtotalCents: 10000, totalCents: 10000 } as never).returning();
  const [hold] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: DAY, pickupDate: "2027-07-06", subtotalCents: 10000, totalCents: 10000 } as never).returning();
  await db.insert(schema.orderItems).values([{ orderId: out.id, productId: castle.id, qty: 2, unitPriceCents: 10000 }, { orderId: back.id, productId: castle.id, qty: 1, unitPriceCents: 10000 }, { orderId: hold.id, productId: castle.id, qty: 1, unitPriceCents: 10000 }]);
  return { out, back, hold, castle, u };
}

describe("pull sheet", () => {
  it("Off by default; default stages; own stages need two lines", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.pullSheetOn, d.pullSplitMultiples, d.pullSheetImageSize]).toEqual([false, false, "none"]);
    expect(P.stagesOf(d)).toEqual(["Not Pulled", "Pulled", "Loaded"]);
    expect(P.stagesOf({ pullStages: "Only one" })).toEqual(P.DEFAULT_STAGES);
    expect(P.stagesOf({ pullStages: "Waiting\nPicked\nChecked\nOn Truck" })).toEqual(["Waiting", "Picked", "Checked", "On Truck"]);
  });
  it("kits parse quantities", () => {
    const k = P.parseKits("Castle = Blower, 4 Stakes, 2x Tarp\nbad");
    expect(k.get("castle")).toEqual([{ name: "Blower", qty: 1 }, { name: "Stakes", qty: 4 }, { name: "Tarp", qty: 2 }]);
  });
  it("lists the day's stops (not holds) with time, kits, multiples, team member filter", async () => {
    const { out, back, hold, u } = await setup();
    const st = { pullSheetOn: true, pullKits: "Castle = Blower, 4 Stakes" };
    const stops = await P.pullSheet(DAY, st);
    const ids = stops.map((s) => `${s.orderId}-${s.kind}`);
    expect(ids).toContain(`${out.id}-delivery`);
    expect(ids).toContain(`${back.id}-pickup`);
    expect(ids.some((x) => x.startsWith(`${hold.id}-`))).toBe(false);
    const o = stops.find((s) => s.orderId === out.id)!;
    expect(o.time).toBe("9:00 AM");
    expect(o.lines.map((l) => `${l.qty} ${l.name} ${l.source}`)).toEqual(["2 Castle item", "2 Blower kit", "8 Stakes kit"]);
    const split = await P.pullSheet(DAY, st, { split: true });
    expect(split.find((s) => s.orderId === out.id)!.lines.filter((l) => l.source === "item").map((l) => l.name)).toEqual(["Castle (1 of 2)", "Castle (2 of 2)"]);
    const mine = await P.pullSheet(DAY, st, { driverId: u.id });
    expect(mine.map((s) => s.orderId)).toEqual([out.id]);
    expect(P.byCategory(stops, "delivery")[0]).toMatchObject({ category: "Bounce Houses" });
  });
  it("stages, changed since pulled, close and open, on the truck, export rows; order untouched", async () => {
    const { out, castle } = await setup();
    const st = { pullSheetOn: true };
    await expect(P.setStage(DAY, out.id, "delivery", `p${castle.id}`, "Bogus", 2, st, who)).rejects.toBeInstanceOf(P.PullError);
    await P.setStage(DAY, out.id, "delivery", `p${castle.id}`, "Loaded", 2, st, who);
    let line = (await P.pullSheet(DAY, st)).find((s) => s.orderId === out.id)!.lines[0];
    expect([line.stage, line.changed]).toEqual(["Loaded", false]);
    expect(P.onTheTruck(await P.pullSheet(DAY, st), st).some((t) => t.orderId === out.id && t.name === "Castle")).toBe(true);
    await db.update(schema.orderItems).set({ qty: 3 }).where(eq(schema.orderItems.orderId, out.id));
    line = (await P.pullSheet(DAY, st)).find((s) => s.orderId === out.id)!.lines[0];
    expect(line.changed).toBe(true);
    expect(line.qty).toBe(3);
    await P.setClosed(DAY, out.id, "delivery", true, who);
    expect((await P.pullSheet(DAY, st)).find((s) => s.orderId === out.id)!.closed).toBe(true);
    await P.setClosed(DAY, out.id, "delivery", false, who);
    expect((await P.pullSheet(DAY, st)).find((s) => s.orderId === out.id)!.closed).toBe(false);
    const rows = P.sheetRows(await P.pullSheet(DAY, st));
    expect(rows[0].length).toBe(P.SHEET_HEADER.length);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, out.id));
    expect([o.status, o.totalCents]).toEqual(["CONFIRMED", 20000]);
    const acts = (await db.select().from(schema.auditLog)).map((a) => a.action);
    expect(acts).toEqual(expect.arrayContaining(["pull.stage", "pull.close"]));
  });
  it("fulfillment report adds up items out and back, at most 62 days", async () => {
    await setup();
    const r = await P.fulfillmentReport("2027-07-01", "2027-07-31");
    const castle = r.find((x) => x.name === "Castle")!;
    expect(castle.out).toBeGreaterThanOrEqual(3);
    expect(castle.back).toBeGreaterThanOrEqual(1);
    await expect(P.fulfillmentReport("2027-01-01", "2027-12-31")).rejects.toBeInstanceOf(P.PullError);
    await expect(P.fulfillmentReport("2027-07-31", "2027-07-01")).rejects.toBeInstanceOf(P.PullError);
  });
  it("wired: page and download check the switch; download is Owner and Secretary only", () => {
    expect(readFileSync("src/app/admin/(app)/pull-sheet/page.tsx", "utf8")).toContain("if (!P.pullSheetOn(st)) notFound();");
    const r = readFileSync("src/app/api/admin/pull-sheet/route.ts", "utf8");
    expect(r).toContain('staff.role !== "owner" && staff.role !== "secretary"');
    expect(r).toContain("if (!P.pullSheetOn(st))");
  });
});
