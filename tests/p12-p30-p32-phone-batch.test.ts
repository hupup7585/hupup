import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Abraham's phone batch (Dec 3, 2026): P12 welcome back with taken items, P30 the phone cart hold (25 minutes, warnings
 * at 20 and 24, released at hang-up), P32 categories key 0 always opens the cart. Whole steps through handleVoice on an
 * in-memory database.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAbatchA", fromNumber: "+18455550144", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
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
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => (globalThis as { __ov?: object }).__ov ?? {} }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true, lateHoursToday: () => null }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false, erevCandleLighting: () => null }));

import { handleVoice, handleCallStatus } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { db, schema } from "@/lib/db";
import { eq, inArray } from "drizzle-orm";

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: h.session.callSid, ...body }, callSid: h.session.callSid, from: "+18455550144" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));
const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
const ov = (o: object) => ((globalThis as { __ov?: object }).__ov = o);

const D1 = "2027-01-12";
let castle = 0;
let boat = 0;
let slide = 0;

async function hold(eventDate: string, lines: [number, number][], minutes = 60) {
  const [o] = await db.insert(schema.orders).values({ eventDate, pickupDate: eventDate, status: "HOLD", channel: "phone", subtotalCents: 0, holdExpiresAt: new Date(Date.now() + minutes * 60_000) } as never).returning();
  for (const [productId, qty] of lines) await db.insert(schema.orderItems).values({ orderId: o.id, productId, qty, unitPriceCents: 10000 } as never);
  return o.id;
}
const expiry = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].holdExpiresAt!.getTime();
const statusOf = async (ids: number[]) => (await db.select().from(schema.orders).where(inArray(schema.orders.id, ids))).map((o) => o.status);

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  const [c] = await db.insert(schema.categories).values({ name: "Water Rentals", spokenName: "Water Rentals", ivrDigit: 3, sortOrder: 3, active: true }).returning();
  const [p1] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle Combo", priceCents: 10000, quantity: 5, active: true, sortOrder: 1 }).returning();
  const [p2] = await db.insert(schema.products).values({ categoryId: c.id, name: "paddle boat", priceCents: 10000, quantity: 5, active: true, sortOrder: 2 }).returning();
  const [p3] = await db.insert(schema.products).values({ categoryId: c.id, name: "Water Slide", priceCents: 10000, quantity: 5, active: true, sortOrder: 3 }).returning();
  castle = p1.id;
  boat = p2.id;
  slide = p3.id;
});
beforeEach(async () => {
  ov({});
  h.session.orderId = null;
  h.session.data = {};
  h.session.status = "in_progress";
  await set("itemTakenMenuV2", false);
});

describe("P12: welcome back, every taken item gets the item-taken screen", () => {
  const takenLine = (p: number, name: string) => ({ p, name, qty: 1, d: D1, holdId: null, state: "taken" });
  it("on by default", () => expect((SETTING_DEFAULTS as Record<string, unknown>).resumeTakenEach).toBe(true));

  it("one taken item: its screen plays once, then the rest of the cart", async () => {
    const free = await hold(D1, [[castle, 1]]);
    h.session.data = { dayOrderIds: [free], resumeLines: [takenLine(boat, "paddle boat")] };
    const r = await call("resume-items");
    expect(redirect(r)).toBe(`booked?p=${boat}&d=${D1}`);
    expect(said(r)).toEqual([]); // no just_booked list
    // the screen's cart key goes to the cart (nothing more taken)
    expect(redirect(await call("taken-choice", { Digits: "0" }, `p=${boat}&d=${D1}`))).toBe("cart");
    expect(redirect(await call("resume-items"))).toBe("cart");
  });

  it("two taken items: the screen for each one, one after the other, then the cart", async () => {
    const free = await hold(D1, [[castle, 1]]);
    h.session.data = { dayOrderIds: [free], resumeLines: [takenLine(boat, "paddle boat"), takenLine(slide, "Water Slide")] };
    const first = await call("resume-items");
    expect(redirect(first)).toBe(`booked?p=${boat}&d=${D1}&rq=1`);
    const screen = await call("booked", {}, `p=${boat}&d=${D1}&rq=1`);
    expect(screen).toContain("taken-choice?p=");
    expect(screen).toContain("rq=1");
    expect(redirect(await call("taken-choice", { Digits: "0" }, `p=${boat}&d=${D1}&rq=1`))).toBe("resume-items");
    const second = await call("resume-items");
    expect(redirect(second)).toBe(`booked?p=${slide}&d=${D1}`);
    expect(redirect(await call("taken-choice", { Digits: "0" }, `p=${slide}&d=${D1}`))).toBe("cart");
    expect(redirect(await call("resume-items"))).toBe("cart");
  });

  it("v2 item taken menu: key 0 goes on to the next taken item the same way", async () => {
    await set("itemTakenMenuV2", true);
    expect(redirect(await call("it2-choice", { Digits: "0" }, `p=${boat}&d=${D1}&rq=1`))).toBe("resume-items");
    expect(redirect(await call("it2-choice", { Digits: "0" }, `p=${boat}&d=${D1}`))).toBe("cart");
  });

  it("no taken items: no change (the cart)", async () => {
    const free = await hold(D1, [[castle, 1]]);
    h.session.data = { dayOrderIds: [free], resumeLines: [] };
    expect(redirect(await call("resume-items"))).toBe("cart");
  });

  it("off: the screen once and the just booked lines, as before", async () => {
    await set("resumeTakenEach", false);
    h.session.data = { dayOrderIds: [], resumeLines: [takenLine(boat, "paddle boat"), takenLine(slide, "Water Slide")] };
    const r = await call("resume-items");
    expect(said(r).filter((s) => s.startsWith("Oh no, someone just grabbed"))).toHaveLength(2);
    expect(redirect(r)).toBe(`booked?p=${boat}&d=${D1}`);
    await set("resumeTakenEach", true);
  });
});

describe("P30: the phone cart hold", () => {
  it("on by default: 25 minutes after the last key; the approved warnings", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).cartHoldP30).toBe(true);
    const { phoneHoldMinutes } = await import("@/lib/orders");
    expect(await phoneHoldMinutes()).toBe(25);
    expect(PROMPTS.cart_warn_5.text).toBe("Your cart will be released in five minutes. To keep your items, please press any key.");
    expect(PROMPTS.cart_warn_1.text).toBe("Your cart will be released in one minute. To keep your items, please press any key now.");
    expect((PROMPTS.cart_warn_5 as { pending?: boolean }).pending).toBeUndefined();
  });

  it("only a key press restarts the 25 minutes; a step with no key leaves the hold", async () => {
    const id = await hold(D1, [[castle, 1]], 10);
    h.session.data = { dayOrderIds: [id] };
    const before = await expiry(id);
    await call("cart");
    expect(await expiry(id)).toBe(before);
    await call("cart-choice", { Digits: "2" });
    expect(Math.round((await expiry(id) - Date.now()) / 60_000)).toBe(25);
  });

  it("waiting on hold music for staff keeps the cart (the caller cannot press keys there; phone audit, Dec 4, 2026)", async () => {
    const id = await hold(D1, [[castle, 1]], 10);
    h.session.data = { dayOrderIds: [id] };
    await call("staff-hold", { QueueTime: "30" }, "k=4");
    expect(Math.round((await expiry(id) - Date.now()) / 60_000)).toBe(25);
  });

  it("20 minutes with no key (5 left): the five-minute warning once, any key keeps the items", async () => {
    const id = await hold(D1, [[castle, 1]], 5);
    h.session.data = { dayOrderIds: [id] };
    const w = await call("cart");
    expect(said(w)).toEqual([PROMPTS.cart_warn_5.text]);
    expect(w).toContain("cart-warn-key?to=cart");
    expect(redirect(w)).toBe("cart");
    const again = await call("cart");
    expect(said(again)).not.toContain(PROMPTS.cart_warn_5.text); // once
    const key = await call("cart-warn-key", { Digits: "5" }, "to=cart");
    expect(redirect(key)).toBe("cart");
    expect(Math.round((await expiry(id) - Date.now()) / 60_000)).toBe(25);
  });

  it("24 minutes with no key (1 left): the one-minute warning", async () => {
    const id = await hold(D1, [[castle, 1]], 1);
    h.session.data = { dayOrderIds: [id] };
    expect(said(await call("cart"))).toEqual([PROMPTS.cart_warn_1.text]);
  });

  it("the caller hangs up: the cart is released right away, even with a keep-after-hang-up time set", async () => {
    await set("timerCartKeepAfterHangup", "10");
    const id = await hold(D1, [[castle, 1]], 20);
    h.session.data = { dayOrderIds: [id] };
    await handleCallStatus(h.session.callSid, "completed");
    expect(await statusOf([id])).not.toContain("HOLD");
    await set("timerCartKeepAfterHangup", "0");
  });

  it("off: no warning, every step renews as before", async () => {
    await set("cartHoldP30", false);
    const id = await hold(D1, [[castle, 1]], 5);
    h.session.data = { dayOrderIds: [id] };
    const r = await call("cart");
    expect(said(r)).not.toContain(PROMPTS.cart_warn_5.text);
    await set("cartHoldP30", true);
  });
});

describe("P32: categories key 0 always opens the cart", () => {
  it("on by default; empty cart: the empty cart line, then the categories list (not the bookings menu)", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).catsKey0Cart).toBe(true);
    h.session.data = { dayOrderIds: [] };
    const k = await call("cats-choice", { Digits: "0" });
    expect(redirect(k)).toBe("cart?fc=1");
    const r = await call("cart", {}, "fc=1");
    expect(said(r)).toEqual([PROMPTS.cart_empty.text]); // the approved line while the new draft waits
    expect(redirect(r)).toBe("cats");
  });
  it("the draft line plays only once Abraham approves it", async () => {
    expect((PROMPTS.cart_empty_cats as { pending?: boolean }).pending).toBe(true);
    ov({ cart_empty_cats: { text: "Your shopping cart is empty. Let us start shopping!", approvedAt: new Date() } });
    h.session.data = { dayOrderIds: [] };
    expect(said(await call("cart", {}, "fc=1"))).toEqual(["Your shopping cart is empty. Let us start shopping!"]);
  });
  it("a cart with items: the cart as today", async () => {
    const id = await hold(D1, [[castle, 1]]);
    h.session.data = { dayOrderIds: [id] };
    expect(await call("cart", { Digits: "" }, "fc=1")).toContain("cart-choice");
  });
  it("off: an empty cart goes back to the bookings menu, as before", async () => {
    await set("catsKey0Cart", false);
    h.session.data = { dayOrderIds: [] };
    expect(redirect(await call("cats-choice", { Digits: "0" }))).toBe("cart");
    expect(redirect(await call("cart"))).toBe("book");
    await set("catsKey0Cart", true);
  });
});
