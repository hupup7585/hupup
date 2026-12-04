import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Item taken menu v2 (Abraham, Dec 3, 2026, 10:50 PM ET, final; Admin "itemTakenMenuV2"). Simulated calls for the
 * 14 tests Abraham listed. Each test has its own category and items so the bookings never mix.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAit2", fromNumber: "+18455550177", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "booking", startedAt: new Date() },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) =>
    Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));

import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { handleVoice, spokenDate } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { reserveItem } from "@/lib/orders";
import { clearSettingsCache, saveSetting } from "@/lib/settings";

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: h.session.callSid, ...body }, callSid: h.session.callSid, from: h.session.fromNumber });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));
const action = (xml: string) => xml.match(/<Gather [^>]*action="([^"]+)"/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const fill = (k: keyof typeof PROMPTS, v: Record<string, string>) => PROMPTS[k].text.replace(/\{(\w+)\}/g, (_, x) => v[x]);

const D = "2027-01-12"; // a Tuesday
const BEFORE = "2027-01-11";
const AFTER = "2027-01-13";
const ENDING = [PROMPTS.cart_key.text, PROMPTS.book_back.text];
let n = 0;

/** A category of three sizes (Small, Castle, Large) plus a Water Slide in its own category. */
async function shop() {
  n++;
  const [cat] = await db.insert(schema.categories).values({ name: `Jumping Balloons ${n}`, sortOrder: n } as never).returning();
  const mk = async (name: string, sizeOrder: number | null, categoryId = cat.id) =>
    (await db.insert(schema.products).values({ categoryId, name: `${name} ${n}`, priceCents: 20000, quantity: 1, active: true, sizeOrder } as never).returning())[0] as { id: number; name: string; categoryId: number };
  const small = await mk("Small Hop", 1);
  const castle = await mk("Castle", 2);
  const large = await mk("Mega Castle", 3);
  const [wcat] = await db.insert(schema.categories).values({ name: `Water Slides ${n}`, sortOrder: 100 + n } as never).returning();
  const slide = await mk("Water Slide", null, wcat.id);
  return { cat: cat.id, small, castle, large, slide };
}
/** Someone else's booking: the item is taken that day. */
async function takenBy(productId: number, eventDate: string) {
  const r = await reserveItem({ orderId: null, productId, qty: 1, eventDate, channel: "POS", status: "CONFIRMED" } as never);
  expect(r.ok).toBe(true);
}
/** The caller's cart for a day. */
async function cart(eventDate: string, productIds: number[]) {
  let orderId: number | null = null;
  for (const productId of productIds) {
    const r = await reserveItem({ orderId, productId, qty: 1, eventDate, channel: "PHONE", status: "HOLD" } as never);
    expect(r.ok).toBe(true);
    if (r.ok) orderId = r.orderId;
  }
  h.session.orderId = orderId;
  h.session.data = { day: eventDate, dayOrderIds: orderId ? [orderId] : [] };
  return orderId;
}

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
});
beforeEach(async () => {
  h.session.orderId = null;
  h.session.data = {};
  await saveSetting("itemTakenMenuV2", true);
  clearSettingsCache();
});

describe("Item taken menu v2", () => {
  it("(14) switch Off: today's item taken menu", async () => {
    await saveSetting("itemTakenMenuV2", false);
    clearSettingsCache();
    const s = await shop();
    const xml = await call("booked", {}, `p=${s.castle.id}&d=${D}`);
    expect(action(xml)).toMatch(/^taken-choice/);
    expect(said(xml)[0]).toBe(PROMPTS.item_not_available.text);
  });

  it("Screen 1: the approved line, then the cart and star lines; 1 = Screen 2, 2 = Screen 3", async () => {
    const s = await shop();
    const xml = await call("booked", {}, `p=${s.castle.id}&d=${D}`);
    expect(said(xml)).toEqual([fill("item_taken", { item: s.castle.name, date: spokenDate(D), category: "jumping balloon" }), ...ENDING]);
    expect(PROMPTS.item_taken.text).toBe("We are sorry, the {item} is no longer available for {date}. To check the closest available {category} on the same date, press 1. For the nearest available date, press 2.");
    expect(xml).toContain("Chirp3-HD-Puck");
    expect(redirect(await call("it2-choice", { Digits: "1" }, `p=${s.castle.id}&d=${D}`))).toBe(`it2-size?p=${s.castle.id}&d=${D}`);
    expect(redirect(await call("it2-choice", { Digits: "2" }, `p=${s.castle.id}&d=${D}`))).toBe(`it2-dates?p=${s.castle.id}&d=${D}&s=1`);
  });

  it("(1) both sizes free: lines 2, 3 and 7; 1 = smaller, 2 = larger", async () => {
    const s = await shop();
    await takenBy(s.castle.id, D);
    const xml = await call("it2-size", {}, `p=${s.castle.id}&d=${D}`);
    expect(said(xml)).toEqual([
      fill("taken_smaller", { item: s.small.name }),
      fill("taken_larger_after", { item: s.large.name }),
      fill("it_line07", { category: "jumping balloons" }),
      ...ENDING,
    ]);
    const q = action(xml)!.split("?")[1];
    expect(redirect(await call("it2-size-choice", { Digits: "1" }, q))).toBe(`qty?p=${s.small.id}&d=${D}`);
    expect(redirect(await call("it2-size-choice", { Digits: "2" }, q))).toBe(`qty?p=${s.large.id}&d=${D}`);
  });

  it("(2) only the larger free: line 4 and 7; 1 = larger", async () => {
    const s = await shop();
    await takenBy(s.castle.id, D);
    await takenBy(s.small.id, D);
    const xml = await call("it2-size", {}, `p=${s.castle.id}&d=${D}`);
    expect(said(xml)).toEqual([fill("taken_larger_only", { item: s.large.name }), fill("it_line07", { category: "jumping balloons" }), ...ENDING]);
    expect(redirect(await call("it2-size-choice", { Digits: "1" }, action(xml)!.split("?")[1]))).toBe(`qty?p=${s.large.id}&d=${D}`);
  });

  it("(3) only the smaller free: lines 5, 6 and 7", async () => {
    const s = await shop();
    await takenBy(s.castle.id, D);
    await takenBy(s.large.id, D);
    const xml = await call("it2-size", {}, `p=${s.castle.id}&d=${D}`);
    expect(said(xml)).toEqual([fill("taken_smaller", { item: s.small.name }), PROMPTS.taken_no_larger.text, fill("it_line07", { category: "jumping balloons" }), ...ENDING]);
  });

  it("(4) nothing free in the category: line 8; 2 = Screen 3", async () => {
    const s = await shop();
    for (const p of [s.small, s.castle, s.large]) await takenBy(p.id, D);
    const xml = await call("it2-size", {}, `p=${s.castle.id}&d=${D}`);
    expect(said(xml)).toEqual([fill("it_line08", { category: "jumping balloons", date: spokenDate(D) }), ...ENDING]);
    expect(PROMPTS.it_line08.text).toBe("We are sorry, there are no more {category} available on {date}. For the nearest available date, press 2.");
    const q = action(xml)!.split("?")[1];
    expect(redirect(await call("it2-size-choice", { Digits: "2" }, q))).toBe(`it2-dates?p=${s.castle.id}&d=${D}&s=2`);
    const one = await call("it2-size-choice", { Digits: "1" }, q); // no size to choose on this screen
    expect(said(one)).toEqual([PROMPTS.not_valid.text]);
  });

  it("(5) key 3 lists every item of the category free that date", async () => {
    const s = await shop();
    await takenBy(s.castle.id, D);
    const q = action(await call("it2-size", {}, `p=${s.castle.id}&d=${D}`))!.split("?")[1];
    expect(redirect(await call("it2-size-choice", { Digits: "3" }, q))).toBe(`category?c=${s.cat}&f=${D}`);
    let lx = await call("category", {}, `c=${s.cat}&f=${D}`);
    const to = redirect(lx); // jumping balloons have their own list step
    if (to && !/<Say/.test(lx)) lx = await call(to.split("?")[0], {}, to.split("?")[1]);
    const list = said(lx).join(" ");
    expect(list).toContain(s.small.name);
    expect(list).toContain(s.large.name);
    expect(list).not.toMatch(new RegExp(`(?<!Mega )${s.castle.name}\\b`)); // the taken one is not offered
  });

  it("(7) the day before and the next day free: lines 9, 10, 13, 14", async () => {
    const s = await shop();
    await takenBy(s.castle.id, D);
    const xml = await call("it2-dates", {}, `p=${s.castle.id}&d=${D}&s=1`);
    expect(said(xml)).toEqual([
      fill("it_line09", { item: s.castle.name, date: spokenDate(BEFORE) }),
      fill("it_line10", { date: spokenDate(AFTER) }),
      PROMPTS.it_l13.text,
      PROMPTS.it_l14.text,
      ...ENDING,
    ]);
    expect(action(xml)).toBe(`it2-dates-choice?p=${s.castle.id}&d=${D}&s=1&b=${BEFORE}&a=${AFTER}`);
  });

  it("(6) Screen 3 skips any date where another cart item is taken", async () => {
    const s = await shop();
    await takenBy(s.castle.id, D);
    await cart(D, [s.slide.id]);
    await takenBy(s.slide.id, "2027-01-07"); // the cart's Water Slide is taken on Thursday the 7th
    await takenBy(s.castle.id, BEFORE); // the Castle is taken the day before
    await takenBy(s.castle.id, "2027-01-10");
    const xml = await call("it2-dates", {}, `p=${s.castle.id}&d=${D}&s=1`);
    const b = new URLSearchParams(action(xml)!.split("?")[1]).get("b")!;
    // the first date before the 12th with the Castle AND the Water Slide free: never a day the slide is out
    expect(b < "2027-01-10").toBe(true);
    expect(["2027-01-07", "2027-01-06"]).not.toContain(b);
    expect(said(xml)[0]).toBe(fill("it_line11", { date: spokenDate(b) }));
    expect(said(xml)[1]).toBe(fill("it_line10", { date: spokenDate(AFTER) }));
  });

  it("(8) neither neighbour free: lines 11 and 12 with the first free dates", async () => {
    const s = await shop();
    for (const d of [BEFORE, D, AFTER]) await takenBy(s.castle.id, d);
    const xml = await call("it2-dates", {}, `p=${s.castle.id}&d=${D}&s=1`);
    const q = new URLSearchParams(action(xml)!.split("?")[1]);
    const b = q.get("b")!;
    const a = q.get("a")!;
    expect(b < BEFORE && a > AFTER).toBe(true);
    expect(said(xml)).toEqual([fill("it_line11", { date: spokenDate(b) }), fill("it_line12", { date: spokenDate(a) }), PROMPTS.it_l13.text, PROMPTS.it_l14.text, ...ENDING]);
  });

  it("(9) key 3, the caller's own date with the item taken there too: Screen 1 again with the new date", async () => {
    const s = await shop();
    await takenBy(s.castle.id, D);
    await takenBy(s.castle.id, "2027-01-20");
    expect(redirect(await call("it2-dates-choice", { Digits: "3" }, `p=${s.castle.id}&d=${D}&s=1`))).toBe(`it2-date?p=${s.castle.id}&n=${D}&s=1`);
    const ask = await call("it2-date", {}, `p=${s.castle.id}&n=${D}&s=1`);
    expect(action(ask)).toBe(`date-heard?p=${s.castle.id}&s=it2&n=${D}&f=1`);
    expect(redirect(await call("date-heard", { Digits: "0120" }, `p=${s.castle.id}&s=it2&n=${D}&f=1`))).toBe(`booked?p=${s.castle.id}&d=2027-01-20`);
    expect(said(await call("booked", {}, `p=${s.castle.id}&d=2027-01-20`))[0]).toBe(fill("item_taken", { item: s.castle.name, date: spokenDate("2027-01-20"), category: "jumping balloon" }));
  });

  it("(10) key 3, the caller's date with another cart item taken: line 16; key 1 removes it", async () => {
    const s = await shop();
    await takenBy(s.castle.id, D);
    const orderId = (await cart(D, [s.slide.id, s.small.id]))!;
    await takenBy(s.slide.id, "2027-01-21");
    expect(redirect(await call("date-heard", { Digits: "0121" }, `p=${s.castle.id}&s=it2&n=${D}&f=1`))).toBe(`it2-move?p=${s.castle.id}&d=2027-01-21&o=${D}&s=1`);
    const xml = await call("it2-move", {}, `p=${s.castle.id}&d=2027-01-21&o=${D}&s=1`);
    expect(said(xml)).toEqual([
      fill("it_line16_a", { date: spokenDate("2027-01-21"), item: s.slide.name }),
      fill("it_line16_b", { category: "jumping balloons" }),
      ...ENDING,
    ]);
    expect([PROMPTS.it_line16_a.text, PROMPTS.it_line16_b.text].join(" ")).toBe("All the items in your cart will be moved to {date}. Please note, the {item} is not available on this date and will be removed from your cart. To confirm this change, press 1. To hear all {category} available on this date, press 2.");
    const done = await call("it2-move-choice", { Digits: "1" }, `p=${s.castle.id}&d=2027-01-21&o=${D}&s=1`);
    expect(said(done)).toEqual([fill("it_line17", { date: spokenDate("2027-01-21") })]);
    expect(redirect(done)).toBe("cart");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
    expect(o.eventDate).toBe("2027-01-21");
    expect(o.status).toBe("HOLD");
    const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
    expect(items.map((i) => i.productId).sort()).toEqual([s.small.id, s.castle.id].sort());
  });

  it("(11) keys 1/2 on Screen 3: line 15, key 1 = line 17, then the cart, every item on the new date", async () => {
    const s = await shop();
    await takenBy(s.castle.id, D);
    const orderId = (await cart(D, [s.slide.id, s.small.id]))!;
    const q = action(await call("it2-dates", {}, `p=${s.castle.id}&d=${D}&s=1`))!.split("?")[1];
    expect(redirect(await call("it2-dates-choice", { Digits: "2" }, q))).toBe(`it2-move?p=${s.castle.id}&d=${AFTER}&o=${D}&s=1`);
    const xml = await call("it2-move", {}, `p=${s.castle.id}&d=${AFTER}&o=${D}&s=1`);
    expect(said(xml)).toEqual([fill("it_line15", { date: spokenDate(AFTER), category: "jumping balloons" }), ...ENDING]);
    expect(redirect(await call("it2-move-choice", { Digits: "2" }, `p=${s.castle.id}&d=${AFTER}&o=${D}&s=1`))).toBe(`category?c=${s.cat}&f=${AFTER}`);
    const done = await call("it2-move-choice", { Digits: "1" }, `p=${s.castle.id}&d=${AFTER}&o=${D}&s=1`);
    expect(said(done)).toEqual([`Your order date has been changed to ${spokenDate(AFTER)}.`]);
    expect(redirect(done)).toBe("cart");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
    expect([o.eventDate, o.status]).toEqual([AFTER, "HOLD"]);
    const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
    expect(items.map((i) => i.productId).sort()).toEqual([s.slide.id, s.small.id, s.castle.id].sort());
    expect(h.session.data.day).toBe(AFTER);
  });

  it("(12) 0 = the cart and star = the screen before, on every screen", async () => {
    const s = await shop();
    const p = s.castle.id;
    const screens: [string, string, string][] = [
      ["it2-choice", `p=${p}&d=${D}`, `category?c=${s.cat}`],
      ["it2-size-choice", `p=${p}&d=${D}&k1=${s.small.id}`, `booked?p=${p}&d=${D}`],
      ["it2-size-choice", `p=${p}&d=${D}&n=1`, `booked?p=${p}&d=${D}`],
      ["it2-dates-choice", `p=${p}&d=${D}&s=1`, `booked?p=${p}&d=${D}`],
      ["it2-dates-choice", `p=${p}&d=${D}&s=2`, `it2-size?p=${p}&d=${D}`],
      ["it2-move-choice", `p=${p}&d=${AFTER}&o=${D}&s=1`, `it2-dates?p=${p}&d=${D}&s=1`],
    ];
    for (const [step, q, star] of screens) {
      expect(redirect(await call(step, { Digits: "0" }, q)), step).toBe("cart");
      expect(redirect(await call(step, { Digits: "*" }, q)), step).toBe(star);
    }
    // the date question (Screen 3 key 3): star goes back to Screen 3
    expect(redirect(await call("date-heard", { Digits: "*", FinishedOnKey: "*" }, `p=${p}&s=it2&n=${D}&f=1`))).toBe(`it2-dates?p=${p}&d=${D}&s=1`);
    // every screen ends with the cart line and the star line
    await takenBy(p, D);
    await cart(D, [s.slide.id]);
    for (const [step, q] of [["booked", `p=${p}&d=${D}`], ["it2-size", `p=${p}&d=${D}`], ["it2-dates", `p=${p}&d=${D}&s=1`], ["it2-move", `p=${p}&d=${AFTER}&o=${D}&s=1`]]) {
      expect(said(await call(step, {}, q)).slice(-2), step).toEqual(ENDING);
    }
  });

  it("(13) a wrong key: not_valid, then the same screen again", async () => {
    const s = await shop();
    const p = s.castle.id;
    const screens: [string, string, string][] = [
      ["it2-choice", `p=${p}&d=${D}`, `booked?p=${p}&d=${D}`],
      ["it2-size-choice", `p=${p}&d=${D}&k1=${s.small.id}`, `it2-size?p=${p}&d=${D}`],
      ["it2-dates-choice", `p=${p}&d=${D}&s=1`, `it2-dates?p=${p}&d=${D}&s=1`],
      ["it2-move-choice", `p=${p}&d=${AFTER}&o=${D}&s=1`, `it2-move?p=${p}&d=${AFTER}&o=${D}&s=1`],
    ];
    for (const [step, q, again] of screens) {
      const xml = await call(step, { Digits: "7" }, q);
      expect(said(xml), step).toEqual([PROMPTS.not_valid.text]);
      expect(redirect(xml), step).toBe(again);
    }
  });

  it("Screen 3 key 4: the same date, the categories", async () => {
    const s = await shop();
    expect(redirect(await call("it2-dates-choice", { Digits: "4" }, `p=${s.castle.id}&d=${D}&s=1`))).toBe("cats");
    expect(h.session.data.day).toBe(D);
  });

  it("the new slots: exact words, no contractions, Puck until a file is uploaded", () => {
    const slots: Record<string, string> = {
      it_l08a: "We are sorry, there are no more", it_l08b: "available on", it_l08c: "For the nearest available date, press 2.",
      it_l09a: "Good news! The", it_l09b: "is available the day before, on", it_l09c: "To choose this date, press 1.",
      it_l10a: "It is also available the next day, on", it_l10b: "To choose this date, press 2.",
      it_l11a: "The first free date before your event date is", it_l11b: "To choose it, press 1.",
      it_l12a: "The next free date after your event date is", it_l12b: "To choose it, press 2.",
      it_l13: "To choose another date, press 3.", it_l14: "To choose another item, press 4.",
      it_l15a: "All the items in your cart will be moved to", it_l15b: "To confirm this change, press 1. To hear all", it_l15c: "available on this date, press 2.",
      it_l16a: "Please note, the", it_l16b: "is not available on this date and will be removed from your cart.",
      it_l17: "Your order date has been changed to",
    };
    for (const [k, t] of Object.entries(slots)) expect(PROMPTS[k as keyof typeof PROMPTS].text, k).toBe(t);
    for (const k of Object.keys(PROMPTS).filter((x) => /^it_l/.test(x))) expect(PROMPTS[k as keyof typeof PROMPTS].text, k).not.toMatch(/\w'\w/);
  });
});
