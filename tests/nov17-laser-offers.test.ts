import { beforeAll, describe, expect, it, vi } from "vitest";

/* Laser tag and offers (Abraham's answers, Nov 17, 2026). In-memory database; nothing is dialed or charged. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAlaser", fromNumber: "+18455550199", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { reserveItem, refreshOrderTotals } from "@/lib/orders";
import { saveSetting } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";
import { deliveryFeeFor } from "@/lib/offer-delivery";
import { OFFER_NOTES } from "@/lib/offers";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAlaser", ...body }, callSid: "CAlaser", from: "+18455550199" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

let maze6 = 0, maze4 = 0, guns6 = 0, balloon = 0;
const ids = { pack6: 0, pack4: 0 };

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [laser] = await db.insert(schema.categories).values({ name: "Laser Tag and Inflatable Mazes", ivrDigit: 2, sortOrder: 2, active: true }).returning();
  const [bounce] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [a, b, c] = await db
    .insert(schema.products)
    .values([
      { categoryId: laser.id, name: "Inflatable Maze with 6 Laser Guns", priceCents: 20000, quantity: 1, active: true, stockGroup: "maze" },
      { categoryId: laser.id, name: "Inflatable Maze with 4 Laser Guns", priceCents: 17500, quantity: 1, active: true, stockGroup: "maze" },
      { categoryId: laser.id, name: "6 Laser Guns", priceCents: 11000, quantity: 3, active: true },
    ])
    .returning();
  [maze6, maze4, guns6] = [a.id, b.id, c.id];
  const [bl] = await db.insert(schema.products).values({ categoryId: bounce.id, name: "Soft Hop", priceCents: 6500, quantity: 5, active: true }).returning();
  balloon = bl.id;
  // The add-on packs, as the migration sets them up (a hidden group, 6-pack first)
  const [addons] = await db.select().from(schema.categories).where(eq(schema.categories.name, "Laser tag add-ons"));
  const [p6, p4] = await db
    .insert(schema.products)
    .values([
      { categoryId: addons.id, name: "Additional 6-Pack Laser Guns", priceCents: 7500, quantity: 10, sizeOrder: 1, active: true },
      { categoryId: addons.id, name: "Additional 4-Pack Laser Guns", priceCents: 5000, quantity: 10, sizeOrder: 2, active: true },
    ])
    .returning();
  ids.pack6 = p6.id;
  ids.pack4 = p4.id;
});

describe("one maze", () => {
  it("both maze items share it: once one is booked for a day, neither can be booked that day", async () => {
    const r1 = await reserveItem({ orderId: null, productId: maze6, qty: 1, eventDate: "2026-12-07", channel: "POS", status: "CONFIRMED" });
    expect(r1.ok).toBe(true);
    const r2 = await reserveItem({ orderId: null, productId: maze4, qty: 1, eventDate: "2026-12-07", channel: "POS", status: "CONFIRMED" });
    expect(r2).toMatchObject({ ok: false, reason: "unavailable" });
    expect((await reserveItem({ orderId: null, productId: maze4, qty: 1, eventDate: "2026-12-09", channel: "POS", status: "CONFIRMED" })).ok).toBe(true);
  });
  it("the add-on packs are a hidden group (off the item list)", async () => {
    const [c] = await db.select().from(schema.categories).where(eq(schema.categories.name, "Laser tag add-ons"));
    expect(c.active).toBe(false);
    expect(c.ivrDigit).toBeNull();
  });
});

describe("laser tag: every third set half price (Owner switch, on; Nov 25, 2026, 4:03 PM)", () => {
  it("maze with 6 guns $200 + 6-pack $75 + 6-pack $37.50 (the maze's guns are the first set, Nov 26, 2026); a 4th set (4-pack) $50", async () => {
    const r = await reserveItem({ orderId: null, productId: maze6, qty: 1, eventDate: "2026-12-14", channel: "POS", status: "CONFIRMED" });
    if (!r.ok) throw new Error("no order");
    await reserveItem({ orderId: r.orderId, productId: ids.pack6, qty: 2, eventDate: "2026-12-14", channel: "POS", status: "CONFIRMED" });
    let [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, r.orderId));
    expect(o.subtotalCents).toBe(31250);
    expect(o.offerNote).toBeNull();
    await reserveItem({ orderId: r.orderId, productId: ids.pack4, qty: 1, eventDate: "2026-12-14", channel: "POS", status: "CONFIRMED" });
    [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, r.orderId));
    expect(o.subtotalCents).toBe(31250 + 5000);
    await refreshOrderTotals(r.orderId);
    [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, r.orderId));
    expect(o.subtotalCents).toBe(31250 + 5000); // halved once, never again
  });
  it("guns only count too: three 6 guns (no maze), the 3rd half off; additional packs need a maze (Nov 24, 2026)", async () => {
    const r = await reserveItem({ orderId: null, productId: guns6, qty: 1, eventDate: "2026-12-21", channel: "POS", status: "CONFIRMED" });
    if (!r.ok) throw new Error("no order");
    expect(await reserveItem({ orderId: r.orderId, productId: ids.pack6, qty: 1, eventDate: "2026-12-21", channel: "POS", status: "CONFIRMED" })).toMatchObject({ ok: false, reason: "needs_maze" });
    await reserveItem({ orderId: r.orderId, productId: guns6, qty: 1, eventDate: "2026-12-21", channel: "POS", status: "CONFIRMED" });
    await reserveItem({ orderId: r.orderId, productId: guns6, qty: 1, eventDate: "2026-12-21", channel: "POS", status: "CONFIRMED" });
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, r.orderId));
    expect(o.subtotalCents).toBe(11000 + 11000 + 5500);
  });
});

describe("Thursday to Sunday (Owner switch)", () => {
  it("delivered Thursday, picked up Monday: 1.5 times the rental; off = regular", async () => {
    const thu = "2026-12-17"; // not in Chanukah (no offers then, Abraham Nov 18, 2026)
    const r = await reserveItem({ orderId: null, productId: balloon, qty: 1, eventDate: thu, pickupDate: "2026-12-21", channel: "POS", status: "CONFIRMED" });
    if (!r.ok) throw new Error("no order");
    let [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, r.orderId));
    expect(o.subtotalCents).toBe(6500);
    await saveSetting("offerThuSunOn", true);
    await refreshOrderTotals(r.orderId);
    [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, r.orderId));
    expect(o.subtotalCents).toBe(9750);
    expect(o.offerNote).toBe(OFFER_NOTES.thuSun);
    await saveSetting("offerThuSunOn", false);
  });
});

describe("4th Sunday free (Owner switch)", () => {
  it("3 Sundays in a row booked: the 4th Sunday's rental is free (the cheapest item); delivery $20 / $30 / $40", async () => {
    const [c] = await db.insert(schema.customers).values({ phone: "+18455550444", name: "Sunday Customer" }).returning();
    for (const d of ["2027-01-03", "2027-01-10", "2027-01-17"]) {
      const r = await reserveItem({ orderId: null, productId: balloon, qty: 1, eventDate: d, channel: "POS", status: "CONFIRMED" });
      if (r.ok) await db.update(schema.orders).set({ customerId: c.id }).where(eq(schema.orders.id, r.orderId));
    }
    const r4 = await reserveItem({ orderId: null, productId: balloon, qty: 1, eventDate: "2027-01-24", channel: "POS", status: "CONFIRMED" });
    if (!r4.ok) throw new Error("no order");
    await db.update(schema.orders).set({ customerId: c.id }).where(eq(schema.orders.id, r4.orderId));
    await saveSetting("offerFourthSundayOn", true);
    await refreshOrderTotals(r4.orderId);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, r4.orderId));
    expect(o.subtotalCents).toBe(0);
    expect(o.offerNote).toBe(OFFER_NOTES.fourthSunday);
    expect([deliveryFeeFor("local", {}, "2027-01-24", o.offerNote), deliveryFeeFor("area", {}, "2027-01-24", o.offerNote), deliveryFeeFor("outside", {}, "2027-01-24", o.offerNote)]).toEqual([2000, 3000, 4000]);
    // a gap (no booking the Sunday before) means no free Sunday
    const r5 = await reserveItem({ orderId: null, productId: balloon, qty: 1, eventDate: "2027-02-07", channel: "POS", status: "CONFIRMED" });
    if (!r5.ok) throw new Error("no order");
    await db.update(schema.orders).set({ customerId: c.id }).where(eq(schema.orders.id, r5.orderId));
    await refreshOrderTotals(r5.orderId);
    const [o5] = await db.select().from(schema.orders).where(eq(schema.orders.id, r5.orderId));
    expect(o5.subtotalCents).toBe(6500);
    await saveSetting("offerFourthSundayOn", false);
  });
});

describe("phone: laser guns add-on only after a maze (Abraham, Nov 24, 2026 revised), repeating after every pack", () => {
  it("after a maze or plain guns: box 25 with the key 9 offer of the same size (Nov 26, 2026, replaces the packs question)", async () => {
    const day = "2026-12-28";
    h.session.orderId = null;
    h.session.data = {};
    expect(redirect(await call("add", {}, `p=${maze6}&d=${day}&q=1`))).toBe(`added-menu?z=${day}%3A6`);
    expect(said(await call("added-menu", {}, `z=${day}:6`))[1]).toBe("To add a second six-pack of laser guns for only 75 dollars, press 9.");
    expect(redirect(await call("packs", {}, `d=${day}`))).toBe(`added-menu?z=${day}%3A6`); // the old step goes on to box 25
  });
  it("the add-on price holds only while the maze is in the cart: without the maze the six-pack is the regular 6 guns price", async () => {
    const r1 = await reserveItem({ orderId: null, productId: maze6, qty: 1, eventDate: "2027-01-11", channel: "POS", status: "CONFIRMED" });
    if (!r1.ok) throw new Error("no maze");
    await reserveItem({ orderId: r1.orderId, productId: ids.pack6, qty: 1, eventDate: "2027-01-11", channel: "POS", status: "CONFIRMED" });
    const price = async () => (await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, r1.orderId))).find((i) => i.productId === ids.pack6)!.unitPriceCents;
    expect(await price()).toBe(7500);
    await db.delete(schema.orderItems).where(eq(schema.orderItems.productId, maze6));
    await refreshOrderTotals(r1.orderId);
    expect(await price()).toBe(11000); // "6 Laser Guns", the regular price
    await db.insert(schema.orderItems).values({ orderId: r1.orderId, productId: maze6, qty: 1, unitPriceCents: 20000 });
    await refreshOrderTotals(r1.orderId);
    expect(await price()).toBe(7500);
  });
});

describe("laser tag list (box 13b, Abraham, Nov 22, 2026)", () => {
  it("the opening line (Nov 22, 2026), four fixed lines in order, then the cart and star lines; the keys pick those items", async () => {
    const [cat] = await db.select().from(schema.categories).where(eq(schema.categories.name, "Laser Tag and Inflatable Mazes"));
    const xml = await call("category", {}, `c=${cat.id}`);
    expect(said(xml)[0]).toBe("Here are our laser tag sets.");
    const lines = said(xml).slice(1);
    expect(lines.slice(0, 3)).toEqual([
      "For the inflatable maze with a six-pack of laser guns, press 1.",
      "For the inflatable maze with a four-pack of laser guns, press 2.",
      "For a six-pack of laser guns without the maze, press 3.",
    ]);
    expect(lines.slice(-2)).toEqual(["To go to your shopping cart, press 0.", "To go back, press star."]);
    h.session.data = {};
    expect(redirect(await call("category-choice", { Digits: "1" }, `c=${cat.id}`))).toBe(`date?p=${maze6}`);
    expect(redirect(await call("category-choice", { Digits: "2" }, `c=${cat.id}`))).toBe(`date?p=${maze4}`);
    expect(redirect(await call("category-choice", { Digits: "3" }, `c=${cat.id}`))).toBe(`date?p=${guns6}`);
  });
});

describe("4th Sunday delivery = twice the zone price (Abraham, Nov 27, 2026, 1:36 AM)", () => {
  it("KJ $20, nearby $30, rest of Orange County $40; KJ changed to $12 -> $24", async () => {
    const { fourthSundayDeliveryCents, deliveryFeeFor } = await import("@/lib/offer-delivery");
    const { OFFER_NOTES } = await import("@/lib/offers");
    const s = { deliveryFeeKjCents: "1000", deliveryFeeAreaCents: "1500", deliveryFeeOutsideCents: "2000" };
    expect([fourthSundayDeliveryCents("local", s), fourthSundayDeliveryCents("area", s), fourthSundayDeliveryCents("outside", s)]).toEqual([2000, 3000, 4000]);
    expect(deliveryFeeFor("local", { ...s, deliveryFeeKjCents: "1200" }, "2027-01-10", OFFER_NOTES.fourthSunday)).toBe(2400);
    // the regular price, even during the free-delivery promo
    expect(fourthSundayDeliveryCents("local", { ...s, deliveryPromoOn: true })).toBe(2000);
  });
});
