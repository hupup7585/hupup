import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * New plan A458 (Dec 3, 2026): surface load options. Staff pick the setup surface on New Booking and Edit Order; the
 * Owner's rules add free accessories (stakes on grass, sandbags on concrete) to the order as accessory needs: no order
 * line, no price. With accessoryStockCheck On (WF-16) they count against the accessory's stock. Switch
 * surfaceAccessoriesOn, Off = today. Test data only, in memory.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 0, kind: "area" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { checkBookable } from "@/lib/availability";
import { createOrderWithItems, editOrderItems, reserveItem, type ReserveResult } from "@/lib/orders";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";
import { setOrderSurface } from "@/lib/surface-accessories";
import { parseSurfaceRules, surfaceOf, surfaceRulesRule, surfaceStopLine, savedAccessories, lineMatches } from "@/lib/surface-rules";
import { DRAFT_WORDS, draftWordsState } from "@/lib/draft-words";
import { PROMPTS } from "@/lib/ivr/prompts";

let house = 0;
let stakes = 0;
let sandbags = 0;
let boat = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [a] = await db.insert(schema.categories).values({ name: "Accessories", ivrDigit: 7, sortOrder: 7, active: true }).returning();
  const [b] = await db.insert(schema.categories).values({ name: "Paddle Boats", ivrDigit: 3, sortOrder: 3, active: true }).returning();
  house = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle Bouncer", priceCents: 20000, quantity: 10, active: true }).returning())[0].id;
  stakes = (await db.insert(schema.products).values({ categoryId: a.id, name: "Stakes", priceCents: 500, quantity: 100, active: true }).returning())[0].id;
  sandbags = (await db.insert(schema.products).values({ categoryId: a.id, name: "Sandbags", priceCents: 700, quantity: 8, active: true }).returning())[0].id;
  boat = (await db.insert(schema.products).values({ categoryId: b.id, name: "Paddle Boat", priceCents: 6000, quantity: 10, active: true }).returning())[0].id;
});

const next = (d: string) => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
};
const book = (items: { productId: number; qty: number }[], date: string, surface?: string): Promise<ReserveResult> =>
  createOrderWithItems({ items, eventDate: date, pickupDate: next(date), channel: "POS", status: "CONFIRMED", ...(surface ? { surface } : {}) });
const details = async (id: number) => ((await db.select({ d: schema.orders.eventDetails }).from(schema.orders).where(eq(schema.orders.id, id)))[0].d ?? {}) as Record<string, unknown>;
const set = (k: string, v: unknown) => saveSetting(k as never, v as never);

describe("A458: the switch, the rules and the drafts", () => {
  it("Off to start, in All Settings with explanations; the starting rules parse", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect(d.surfaceAccessoriesOn).toBe(false);
    expect(configDef("surfaceAccessoriesOn")?.type).toBe("bool");
    for (const k of ["surfaceAccessoriesOn", "surfaceAccessoryRules", "surfaceQuestionWordsDraft", "surfaceQuestionWords"]) expect(CONFIG_EXPLANATIONS[k]?.what, k).toBeTruthy();
    const rules = parseSurfaceRules(d.surfaceAccessoryRules);
    expect(rules.get("grass")).toEqual([{ accessory: "Stakes", qty: 4, per: "bounce house" }]);
    expect(rules.get("concrete")).toEqual([{ accessory: "Sandbags", qty: 4, per: "bounce house" }]);
    expect(rules.get("indoor")).toEqual([]);
    expect(validateConfig(configDef("surfaceAccessoryRules")!, "sand: Stakes x6 per bounce house, Sandbags x2").ok).toBe(true);
    expect(surfaceRulesRule("mud: Stakes x4")).toMatch(/not a surface/);
    expect(surfaceRulesRule("grass: lots of stakes")).not.toBeNull();
    expect([surfaceOf("Concrete or Asphalt"), surfaceOf("asphalt"), surfaceOf("Indoors"), surfaceOf("roof")]).toEqual(["concrete", "concrete", "indoor", null]);
    expect(lineMatches("bounce house", "Castle Bouncer", "Bounce Houses")).toBe(true);
    expect(lineMatches("bounce house", "Paddle Boat", "Paddle Boats")).toBe(false);
  });
  it("the customer is never asked: the website words are a draft waiting for Abraham, the phone question is a pending prompt", () => {
    const w = draftWordsState("surfaceQuestion", SETTING_DEFAULTS as unknown as Record<string, unknown>);
    expect(w.waiting).toBe(true);
    expect(w.approved).toBe("");
    expect(DRAFT_WORDS.surfaceQuestion.page).toBe("/admin/owner-settings/surface-accessories");
    expect(PROMPTS.site_surface.pending).toBe(true);
    expect((SETTING_DEFAULTS as Record<string, unknown>).phoneSiteQuestions).toBe(false);
  });
});

describe("A458: surface accessories on orders", () => {
  it("Off: a surface sent with a booking adds nothing, and nothing changes", async () => {
    await set("surfaceAccessoriesOn", false);
    await set("accessoryStockCheck", true);
    const r = await book([{ productId: house, qty: 2 }], "2027-11-01", "grass");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(await details(r.orderId)).toEqual({});
    expect((await setOrderSurface(r.orderId, "grass")).ok).toBe(true);
    expect(await details(r.orderId)).toEqual({});
    expect(await checkBookable(stakes, 100, "2027-11-01", db, next("2027-11-01"))).toBe(100);
  });

  it("On with grass: stakes are added, 4 per bounce house, free (no order line, no price, same subtotal)", async () => {
    await set("surfaceAccessoriesOn", true);
    await set("accessoryStockCheck", false);
    const plain = await book([{ productId: house, qty: 2 }, { productId: boat, qty: 1 }], "2027-11-02");
    const r = await book([{ productId: house, qty: 2 }, { productId: boat, qty: 1 }], "2027-11-02", "grass");
    expect(plain.ok && r.ok).toBe(true);
    if (!r.ok || !plain.ok) return;
    const d = await details(r.orderId);
    expect(d).toMatchObject({ surfaceKey: "grass", surface: "Grass" });
    expect(savedAccessories(d)).toEqual([{ productId: stakes, name: "Stakes", qty: 8 }]);
    const lines = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, r.orderId));
    expect(lines.some((l) => l.productId === stakes)).toBe(false);
    const [o, p] = await Promise.all([r.orderId, plain.orderId].map(async (id) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0]));
    expect(o.subtotalCents).toBe(p.subtotalCents);
    expect(o.servicesCents).toBe(p.servicesCents);
    // indoor: no stakes; the surface is kept, the accessories come off
    expect((await setOrderSurface(r.orderId, "indoor")).ok).toBe(true);
    expect(savedAccessories(await details(r.orderId))).toEqual([]);
    expect((await details(r.orderId)).surfaceKey).toBe("indoor");
    // Edit Order: the saved surface is worked out again for the new items
    expect((await setOrderSurface(r.orderId, "grass")).ok).toBe(true);
    const e = await editOrderItems(r.orderId, { items: [{ productId: house, qty: 3 }], eventDate: "2027-11-02", pickupDate: next("2027-11-02") });
    expect(e.ok).toBe(true);
    expect(savedAccessories(await details(r.orderId))).toEqual([{ productId: stakes, name: "Stakes", qty: 12 }]);
    // the Event Details box keeps the surface and its accessories
    const { saveEventDetails } = await import("@/lib/event-details");
    await saveEventDetails(r.orderId, { venue: "Shul Hall", surface: "typed" }, null);
    expect(await details(r.orderId)).toMatchObject({ venue: "Shul Hall", surfaceKey: "grass", surface: "Grass" });
    expect(savedAccessories(await details(r.orderId))).toHaveLength(1);
    // logged
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.surface_accessories"));
    expect(log.length).toBeGreaterThan(0);
  });

  it("accessory stock is respected with accessoryStockCheck On: the last sandbags can't be double-booked", async () => {
    await set("surfaceAccessoriesOn", true);
    await set("accessoryStockCheck", true);
    const day = "2027-11-10";
    const first = await book([{ productId: house, qty: 2 }], day, "concrete"); // 8 sandbags, all of them
    expect(first.ok).toBe(true);
    expect(await checkBookable(sandbags, 8, day, db, next(day))).toBe(0);
    // a second concrete booking the same day is refused with the reason, and nothing is booked
    const before = (await db.select().from(schema.orders)).length;
    const second = await book([{ productId: house, qty: 1 }], day, "concrete");
    expect(second).toMatchObject({ ok: false, reason: "unavailable" });
    expect(!second.ok && "message" in second ? second.message : "").toMatch(/No sandbags free on Nov 10/);
    expect((await db.select().from(schema.orders)).length).toBe(before);
    // booking the sandbags themselves is refused too
    expect((await reserveItem({ productId: sandbags, qty: 1, eventDate: day, pickupDate: next(day), channel: "PHONE", holdExpiresAt: new Date(Date.now() + 60_000) })).ok).toBe(false);
    // an existing order switched to concrete that day is refused and stays as it was
    const other = await book([{ productId: house, qty: 1 }], day, "grass");
    expect(other.ok).toBe(true);
    if (!other.ok) return;
    const was = await details(other.orderId);
    const sw = await setOrderSurface(other.orderId, "concrete");
    expect(sw.ok).toBe(false);
    expect(await details(other.orderId)).toEqual(was);
    // the order that holds them can save itself again (its own sandbags never count against it)
    if (first.ok) expect((await setOrderSurface(first.orderId, "concrete")).ok).toBe(true);
    // the next day is free
    expect((await book([{ productId: house, qty: 2 }], "2027-11-12", "concrete")).ok).toBe(true);
    // Off: the stock is not counted (today)
    await set("accessoryStockCheck", false);
    expect((await book([{ productId: house, qty: 1 }], day, "concrete")).ok).toBe(true);
  });

  it("drivers see the items with no prices", async () => {
    await set("surfaceAccessoriesOn", true);
    const r = await book([{ productId: house, qty: 1 }], "2027-11-20", "grass");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const line = surfaceStopLine(await details(r.orderId));
    expect(line).toBe("Surface Accessories (Grass): 4 × Stakes");
    expect(line).not.toMatch(/\$|\d+\.\d\d|price|cents/i);
    expect(surfaceStopLine({ surface: "grass, typed by hand" })).toBe("");
    const page = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    expect(page).toContain("data-stop-surface-accessories");
    expect(page).toMatch(/surfaceStopLine\(o\.eventDetails\)/);
    // what is saved on the order has no price field
    expect(JSON.stringify((await details(r.orderId)).surfaceAccessories)).not.toMatch(/price|cents|amount/i);
  });

  it("staff only: the surface list is on New Booking and Edit Order, never on a customer page", () => {
    const form = readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8");
    expect(form).toContain("Setup Surface (Staff Only)");
    expect(readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8")).toContain("surfaceAccessoriesOn !== true");
    expect(readFileSync("src/app/admin/(app)/pos/actions.ts", "utf8")).toContain("surface: input.surface");
    expect(readFileSync("src/app/admin/(app)/pos/edit-actions.ts", "utf8")).toContain("setOrderSurface");
    for (const f of ["src/app/book/page.tsx", "src/app/rentals/[item]/page.tsx"]) expect(readFileSync(f, "utf8")).not.toMatch(/surface-accessories|surfaceAccessories/);
  });
});
