import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A (Dec 1, 2026), booking items: whole simulated phone steps (handleVoice). */
const h = vi.hoisted(() => ({
  session: { callSid: "CAhotA", fromNumber: "+18455550191", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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

import { db, schema } from "@/lib/db";
import { reserveItem } from "@/lib/orders";
import { handleVoice } from "@/lib/ivr/flow";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAhotA", ...body }, callSid: "CAhotA", from: "+18455550191" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&")).join(" ");
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const book = async (productId: number, date: string, pickupDate?: string) => {
  const r = await reserveItem({ orderId: null, productId, qty: 1, eventDate: date, channel: "POS", status: "CONFIRMED", ...(pickupDate ? { pickupDate } : {}) });
  if (!r.ok) throw new Error(`could not book ${productId} on ${date}`);
};

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});
beforeEach(() => {
  h.session.data = {};
});

describe("item 39: closest sizes look at every item of the category, not only the first 9", () => {
  it("the only free larger size is the 10th item: offered (key 1), never 'nothing free'", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Big Balloons", ivrDigit: 4, sortOrder: 4, active: true }).returning();
    const rows = await db
      .insert(schema.products)
      .values(Array.from({ length: 11 }, (_, i) => ({ categoryId: c.id, name: `Balloon ${i + 1}`, priceCents: 10000, quantity: 1, active: true, sortOrder: i + 1, sizeOrder: i < 2 ? i + 1 : i === 9 ? 3 : null })))
      .returning();
    const date = "2027-01-12";
    await book(rows[0].id, date); // the smaller one is taken
    await book(rows[1].id, date); // the caller's item is taken
    const xml = await call("taken-size", {}, `p=${rows[1].id}&d=${date}`);
    expect(said(xml)).toContain("The larger option is the Balloon 10");
    expect(xml).toContain(`k1=${rows[9].id}`);
  });
});

describe("item 46: closest sizes with nothing free in the category stays on the item taken menu", () => {
  it("the only item is taken: the approved 'nothing is available in that section' line, then the item taken menu (not the bookings menu)", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Solo Boats", ivrDigit: 6, sortOrder: 6, active: true }).returning();
    const [only] = await db.insert(schema.products).values({ categoryId: c.id, name: "Solo Boat", priceCents: 10000, quantity: 1, active: true, sortOrder: 1, sizeOrder: 1 }).returning();
    const date = "2027-01-19";
    await book(only.id, date);
    const xml = await call("taken-size", {}, `p=${only.id}&d=${date}`);
    expect(said(xml)).toContain("Sorry, nothing is available in that section right now.");
    expect(redirect(xml)).toBe(`booked?p=${only.id}&d=${date}`);
  });
});

describe("item 40: a failed add that stays in booking never says 'back to the main menu'", () => {
  it("the add fails (item switched off meanwhile): not the main-menu line; the categories menu; the new slot waits for Abraham", async () => {
    const { PROMPTS, promptWaiting } = await import("@/lib/ivr/prompts");
    expect(promptWaiting({}, "went_wrong_try")).toBe(true);
    expect(PROMPTS.went_wrong_try.text).toBe("Sorry, something went wrong. Please try again.");
    const [c] = await db.insert(schema.categories).values({ name: "Off Items", ivrDigit: 8, sortOrder: 8, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Switched Off", priceCents: 10000, quantity: 3, active: false, sortOrder: 1 }).returning();
    const xml = await call("add", {}, `p=${p.id}&d=2027-01-21&q=1`);
    expect(said(xml)).not.toContain("main menu");
    expect(redirect(xml)).toBe("cats");
  });
});

describe("item 45:nearest days with nothing free", () => {
  it("the explanation slot waits for Abraham's words (silent until approved); star on the date question goes back to the item taken menu", async () => {
    const { PROMPTS, promptWaiting } = await import("@/lib/ivr/prompts");
    expect(PROMPTS.taken_no_dates.text).toBe("The {item} is not available on any date in the next three months.");
    expect(promptWaiting({}, "taken_no_dates")).toBe(true);
    const [c] = await db.insert(schema.categories).values({ name: "None Free", ivrDigit: 7, sortOrder: 7, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Never Free", priceCents: 10000, quantity: 0, active: true, sortOrder: 1 }).returning();
    const date = "2027-01-20";
    const xml = await call("nearest-date", {}, `p=${p.id}&d=${date}`);
    expect(said(xml)).not.toContain("not available on any date"); // waiting: never played before his OK
    const action = xml.match(/action="([^"]+date-heard[^"]*)"/)![1].replace(/&amp;/g, "&");
    expect(action).toContain(`n=${date}`);
    const q = new URL(action).searchParams.toString();
    expect(redirect(await call("date-heard", { Digits: "*" }, q))).toBe(`booked?p=${p.id}&d=${date}`);
  });
});

describe("item 41: 'next day too' and an item taken never loops", () => {
  it("a larger size free on the first day but booked on the kept next day is not offered", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Span Balloons", ivrDigit: 5, sortOrder: 5, active: true }).returning();
    const [a, b] = await db
      .insert(schema.products)
      .values([
        { categoryId: c.id, name: "Span Small", priceCents: 10000, quantity: 1, active: true, sortOrder: 1, sizeOrder: 1 },
        { categoryId: c.id, name: "Span Large", priceCents: 20000, quantity: 1, active: true, sortOrder: 2, sizeOrder: 2 },
      ])
      .returning();
    const date = "2027-01-12";
    await book(a.id, date); // the caller's item is taken
    await book(b.id, "2027-01-13"); // the larger one is out the next day
    // the caller kept the rental for the next day too: it is out Jan 12 and 13, picked up Jan 14
    h.session.data = { spanDays: { [date]: { after: "2027-01-14", days: 2 } } };
    const xml = await call("taken-size", {}, `p=${a.id}&d=${date}`);
    expect(said(xml)).not.toContain("Span Large");
    // nothing free over both days: the list of what is free that day (as when no size is free), never the same offer again
    expect(redirect(xml)).toBe(`category?c=${c.id}&f=${date}`);
  });
});
