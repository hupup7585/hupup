import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Admin handoff Phase 4, phone part (Nov 28, 2026): the hotline follows Catalog > Item types when the Owner set them.
 * Categories and items here have names that say nothing (no "laser", "maze", "6", "paddle", "balloon", "ocean"), so
 * only the Owner's types can make the phone treat them right. With nothing set, the phone baseline is unchanged
 * (tests/baseline). Simulated calls through the real hotline steps, in-memory database.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAph4", fromNumber: "+18455550466", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false, bookingLock: () => ({ locked: false }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";

const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAph4", ...body }, callSid: "CAph4", from: "+18455550466" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const gatherAction = (xml: string) => xml.match(/<Gather [^>]*action="([^"]+)"/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
async function follow(action: string, body: Record<string, string> = {}, q = "") {
  let xml = await call(action, body, q);
  for (let i = 0; i < 8 && !xml.includes("<Gather"); i++) {
    const to = redirect(xml);
    if (!to) break;
    const [a, qs = ""] = to.split("?");
    xml = await call(a, {}, qs);
  }
  return xml;
}

const id: Record<string, number> = {};
let week = 0;
const nextDate = () => new Date(Date.UTC(2027, 6, 13) + week++ * 7 * 86400000).toISOString().slice(0, 10); // Tuesdays, summer 2027
const seeded = () => Object.fromEntries(Object.entries(id).filter(([k]) => k.startsWith("seed:")).map(([, v]) => [v, "other"]));
const linesOf = async (orderId: number) => db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId)).orderBy(schema.orderItems.id);

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const cats = await db
    .insert(schema.categories)
    .values([
      { name: "Arena", ivrDigit: 2, sortOrder: 2, active: true },
      { name: "Extras", sortOrder: 8, active: true },
      { name: "Moonwalks", ivrDigit: 1, sortOrder: 1, active: true },
      { name: "Spheres", sortOrder: 9, active: true },
      { name: "Lake Fun", ivrDigit: 3, sortOrder: 3, active: true },
      { name: "Laser Lounge", sortOrder: 4, active: true },
    ])
    .returning();
  [id.arena, id.extras, id.moon, id.spheres, id.lake, id.lounge] = cats.map((c) => c.id);
  const prods = await db
    .insert(schema.products)
    .values([
      { categoryId: id.arena, name: "Arena Alpha", priceCents: 20000, quantity: 2, active: true, sizeOrder: 1 },
      { categoryId: id.arena, name: "Arena Beta", priceCents: 17500, quantity: 2, active: true, sizeOrder: 2 },
      { categoryId: id.arena, name: "Kit Alpha", priceCents: 11000, quantity: 3, active: true, sizeOrder: 3 },
      { categoryId: id.arena, name: "Kit Beta", priceCents: 7500, quantity: 3, active: true, sizeOrder: 4 },
      { categoryId: id.extras, name: "Extra Alpha", priceCents: 7500, quantity: 3, active: true, sizeOrder: 1 },
      { categoryId: id.extras, name: "Extra Beta", priceCents: 5000, quantity: 3, active: true, sizeOrder: 2 },
      { categoryId: id.moon, name: "Castle Royal", priceCents: 25000, quantity: 3, active: true, sizeOrder: 1 },
      { categoryId: id.spheres, name: "Small set", priceCents: 2500, quantity: 5, active: true, sizeOrder: 1 },
      { categoryId: id.spheres, name: "Medium set", priceCents: 4000, quantity: 5, active: true, sizeOrder: 2 },
      { categoryId: id.spheres, name: "Large set", priceCents: 5500, quantity: 5, active: true, sizeOrder: 3 },
      { categoryId: id.lake, name: "Duo Package", priceCents: 30000, quantity: 3, active: true, sizeOrder: 1 },
      { categoryId: id.lounge, name: "Lounge Chair", priceCents: 5000, quantity: 3, active: true, sizeOrder: 1 },
    ])
    .returning();
  [id.arenaA, id.arenaB, id.kitA, id.kitB, id.extraA, id.extraB, id.castle, id.small, id.medium, id.large, id.duo, id.chair] = prods.map((p) => p.id);
  await saveSetting("laserThirdSetHalfOn", true);
  // the database's own "Ocean balls" and "Laser tag add-ons" groups (seeded by name) are set to Other here, so only the
  // Owner-typed groups count (a category set as another kind never counts by its name)
  for (const n of ["Ocean balls", "Laser tag add-ons"]) {
    const [c] = await db.select().from(schema.categories).where(eq(schema.categories.name, n));
    if (c) id[`seed:${n}`] = c.id;
  }
  await saveSetting(
    "itemTypes",
    JSON.stringify({
      categories: { ...seeded(), [id.arena]: "laser_tag", [id.extras]: "laser_addons", [id.moon]: "jumping_balloon", [id.spheres]: "ocean_balls", [id.lake]: "paddle_boat", [id.lounge]: "other" },
      products: { [id.arenaA]: "maze_six", [id.arenaB]: "maze_four", [id.kitA]: "six_guns", [id.kitB]: "four_guns", [id.extraA]: "six_guns", [id.extraB]: "four_guns" },
    }),
  );
});
beforeEach(() => {
  h.session.orderId = null;
  h.session.data = {};
});

describe("laser tag set by the Owner (names say nothing)", () => {
  it("the list gives the recorded keys 1-4 by role: 1 = maze with 6, 2 = maze with 4, 3 = 6 guns, 4 = 4 guns", async () => {
    const list = await call("category", {}, `c=${id.arena}`);
    for (const k of ["laser_item_1", "laser_item_2", "laser_item_3", "laser_item_4"] as const) expect(said(list).join(" ")).toContain(PROMPTS[k].text.slice(0, 20));
    h.session.data = { day: nextDate() };
    const d = h.session.data.day as string;
    expect(redirect(await call("category-choice", { Digits: "1" }, `c=${id.arena}`))).toBe(`qty?p=${id.arenaA}&d=${d}`);
    expect(redirect(await call("category-choice", { Digits: "2" }, `c=${id.arena}`))).toBe(`qty?p=${id.arenaB}&d=${d}`);
    expect(redirect(await call("category-choice", { Digits: "3" }, `c=${id.arena}`))).toBe(`qty?p=${id.kitA}&d=${d}`);
    expect(redirect(await call("category-choice", { Digits: "4" }, `c=${id.arena}`))).toBe(`qty?p=${id.kitB}&d=${d}`);
  });
  it("after the maze with 6, key 9 offers the extra six-pack (the Owner's add-on group) at its add-on price; 9 adds it", async () => {
    const date = nextDate();
    const screen = await follow("add", {}, `p=${id.arenaA}&d=${date}&q=1`);
    expect(said(screen)).toContain("To add a second six-pack of laser guns for only 75 dollars, press 9.");
    const [a, qs = ""] = gatherAction(screen)!.split("?");
    await follow(a, { Digits: "9" }, qs);
    expect((await linesOf(h.session.orderId!)).map((l) => l.productId)).toEqual([id.arenaA, id.extraA]);
  });
  it("6 guns with no maze: key 9 offers a second 6 guns at its own price", async () => {
    const date = nextDate();
    const screen = await follow("add", {}, `p=${id.kitA}&d=${date}&q=1`);
    expect(said(screen)).toContain("To add a second six-pack of laser guns for 110 dollars, press 9.");
  });
  it("a category the Owner set as Other is never laser tag, even named 'Laser Lounge': a plain list, no laser keys", async () => {
    h.session.data = { day: nextDate() };
    expect(redirect(await call("category-choice", { Digits: "1" }, `c=${id.lounge}`))).toBe(`qty?p=${id.chair}&d=${h.session.data.day}`);
    const screen = await follow("add", {}, `p=${id.chair}&d=${nextDate()}&q=1`);
    expect(said(screen).join(" ")).not.toContain("laser guns");
  });
});

describe("jumping balloons, ocean balls and paddle boats set by the Owner", () => {
  it("'Moonwalks' is the jumping balloons list; after the first one, box 25 offers ocean balls (key 9) from 'Spheres'", async () => {
    expect(redirect(await call("category", {}, `c=${id.moon}`))).toBe(`balloons?c=${id.moon}`);
    const date = nextDate();
    const added = await call("add", {}, `p=${id.castle}&d=${date}&q=1`);
    expect(redirect(added)).toBe(`added-menu?o=${date}`);
    const offer = await follow("added-menu", {}, `o=${date}`);
    expect(said(offer)).toContain(PROMPTS.ocean_offer.text);
    const [ka, kq = ""] = gatherAction(offer)!.split("?");
    const amounts = await follow(ka, { Digits: "9" }, kq);
    expect(gatherAction(amounts)).toMatch(/^ocean-choice\?d=/);
    const [oa, oq = ""] = gatherAction(amounts)!.split("?");
    await follow(oa, { Digits: "2" }, oq);
    expect((await linesOf(h.session.orderId!)).map((l) => l.productId)).toContain(id.medium);
  });
  it("'Lake Fun' is paddle boats: the paddle opening line, and box 25 offers a second one", async () => {
    const list = await call("category", {}, `c=${id.lake}`);
    expect(said(list)).toContain(PROMPTS.paddle_open.text);
    const date = nextDate();
    expect(redirect(await call("add", {}, `p=${id.duo}&d=${date}&q=1`))).toBe(`added-second?p=${id.duo}&d=${date}`);
  });
});

describe("nothing set: the names decide, exactly as before", () => {
  it("with the types cleared, 'Arena' is a plain list and 'Moonwalks' is not the balloons list", async () => {
    await saveSetting("itemTypes", "");
    try {
      expect(redirect(await call("category", {}, `c=${id.moon}`))).not.toBe(`balloons?c=${id.moon}`);
      h.session.data = { day: nextDate() };
      expect(redirect(await call("category-choice", { Digits: "1" }, `c=${id.arena}`))).toBe(`qty?p=${id.arenaA}&d=${h.session.data.day}`);
      const date = nextDate();
      expect(redirect(await call("add", {}, `p=${id.arenaA}&d=${date}&q=1`))).toBe("added-menu"); // no laser set, no key 9
    } finally {
      await saveSetting(
        "itemTypes",
        JSON.stringify({
          categories: { ...seeded(), [id.arena]: "laser_tag", [id.extras]: "laser_addons", [id.moon]: "jumping_balloon", [id.spheres]: "ocean_balls", [id.lake]: "paddle_boat", [id.lounge]: "other" },
          products: { [id.arenaA]: "maze_six", [id.arenaB]: "maze_four", [id.kitA]: "six_guns", [id.kitB]: "four_guns", [id.extraA]: "six_guns", [id.extraB]: "four_guns" },
        }),
      );
    }
  });
});

describe("box 56 (the spoken total) groups by the Owner's types", () => {
  it("'Arena' lines are laser tag sets, 'Extras' go with them without counting, 'Lake Fun' is paddle boats, 'Spheres' go with the balloons", async () => {
    const { rentalKind } = await import("@/lib/box56");
    expect(rentalKind("Arena", "Arena Alpha", "laser_tag")).toEqual({ kind: "laser_tag_set", counts: true });
    expect(rentalKind("Extras", "Extra Alpha", "laser_addons")).toEqual({ kind: "laser_tag_set", counts: false });
    expect(rentalKind("Lake Fun", "Duo Package", "paddle_boat")).toEqual({ kind: "paddle_boat_package", counts: true });
    expect(rentalKind("Lake Fun", "Single", "paddle_boat")).toEqual({ kind: "paddle_boat", counts: true });
    expect(rentalKind("Spheres", "Small set", "ocean_balls")).toEqual({ kind: "jumping_balloon", counts: false });
    expect(rentalKind("Laser Lounge", "Lounge Chair", "other")).toEqual({ kind: "jumping_balloon", counts: true });
  });
  it("nothing set: the category name, as before", async () => {
    const { rentalKind } = await import("@/lib/box56");
    expect(rentalKind("Laser Tag and Inflatable Mazes", "6 Laser Guns")).toEqual({ kind: "laser_tag_set", counts: true });
    expect(rentalKind("Laser tag add-ons", "Additional 6-Pack")).toEqual({ kind: "laser_tag_set", counts: false });
    expect(rentalKind("Arena", "Arena Alpha")).toEqual({ kind: "jumping_balloon", counts: true });
  });
});
