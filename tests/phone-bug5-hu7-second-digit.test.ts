import { beforeAll, describe, expect, it, vi } from "vitest";

/* Phone bug 5 (HU7, Dec 1, 2026): a list of 10 or more items waits for a second digit only after a key that starts a
   two-digit choice (1 for 10-12), the jumping-balloon way; any other key acts at once. Simulated calls. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAhu7", fromNumber: "+18455550189", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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
import { handleVoice } from "@/lib/ivr/flow";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAhu7", ...body }, callSid: "CAhu7", from: "+18455550189" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const gather = (xml: string) => xml.match(/<Gather [^>]*>/)?.[0] ?? "";

let catId = 0;
const ids: number[] = [];

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [cat] = await db.insert(schema.categories).values({ name: "Concessions", spokenName: "concessions", sortOrder: 5, active: true }).returning();
  catId = cat.id;
  for (let i = 1; i <= 12; i++) {
    const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: `Machine ${i}`, priceCents: 5000, quantity: 2, sortOrder: i, active: true }).returning();
    ids.push(p.id);
  }
});

describe("HU7: a 12-item list", () => {
  it("the list takes one key at a time with the usual no-key wait (never a 2-second, 2-digit gather)", async () => {
    const g = gather(await call("category", {}, `c=${catId}`));
    expect(g).not.toMatch(/numDigits="2"/);
    expect(g).toMatch(/numDigits="1"/);
  });
  it("any key other than 1 acts at once (no wait for a second digit)", async () => {
    const xml = await call("category-choice", { Digits: "5" }, `c=${catId}`);
    expect(xml).not.toMatch(/<Gather/);
    expect(redirect(xml)).toBe(`date?p=${ids[4]}`);
  });
  it("1 waits (Admin two-digit timer) for a second digit; 1 then 2 = item 12", async () => {
    const xml = await call("category-choice", { Digits: "1" }, `c=${catId}`);
    expect(gather(xml)).toMatch(/numDigits="1"/);
    expect(gather(xml)).toMatch(/timeout="2"/);
    expect(gather(xml)).toMatch(/finishOnKey="#"/);
    expect(gather(xml)).toContain(`category-choice?c=${catId}&amp;k=1`);
    expect(redirect(await call("category-choice", { Digits: "2" }, `c=${catId}&k=1`))).toBe(`date?p=${ids[11]}`);
  });
  it("1 and no second digit (or pound): item 1", async () => {
    expect(redirect(await call("category-choice", {}, `c=${catId}&k=1`))).toBe(`date?p=${ids[0]}`);
  });
  it("1 then 5 (no item 15): the wrong-key line and the same list, keeping the 'free on that date' filter", async () => {
    expect(redirect(await call("category-choice", { Digits: "5" }, `c=${catId}&k=1&f=2026-12-15`))).toBe(`category?c=${catId}&f=2026-12-15`);
  });
  it("star and 0 still act at once", async () => {
    expect(redirect(await call("category-choice", { Digits: "*" }, `c=${catId}`))).toBe("cats");
    expect(redirect(await call("category-choice", { Digits: "0" }, `c=${catId}`))).toMatch(/^cart\?c=/);
  });
});

/* Phone bug 6 (HU8, Dec 1, 2026): back to the item list from the cart keeps the "free on that date" filter, also after
   the cart's own steps (remove an item, ocean balls). */
describe("HU8: the cart goes back to the same filtered list", () => {
  const F = "2026-12-15";
  it("list (filtered) -> 0 cart -> 3 remove -> remove item 1 -> the cart -> the same filtered list", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-29T17:00:00Z"));
    try {
      await call("add", {}, `p=${ids[0]}&d=${F}&q=1`);
      await call("add", {}, `p=${ids[1]}&d=${F}&q=1`);
      expect(redirect(await call("category-choice", { Digits: "0" }, `c=${catId}&f=${F}`))).toBe(`cart?c=${catId}&f=${F}`);
      expect(redirect(await call("cart", {}, `c=${catId}&f=${F}`))).toBe(`category?c=${catId}&f=${F}`);
      expect(redirect(await call("cart-choice", { Digits: "3" }, `c=${catId}&f=${F}`))).toBe(`remove?c=${catId}&f=${F}`);
      expect(await call("remove", {}, `c=${catId}&f=${F}`)).toContain(`remove-choice?c=${catId}&amp;f=${F}`);
      expect(redirect(await call("remove-choice", { Digits: "1" }, `c=${catId}&f=${F}`))).toBe(`cart?u=1&c=${catId}&f=${F}`);
      expect(redirect(await call("cart", {}, `u=1&c=${catId}&f=${F}`))).toBe(`category?c=${catId}&f=${F}`);
      // star from the remove list: back to the cart, the list kept
      expect(redirect(await call("remove-choice", { Digits: "*" }, `c=${catId}&f=${F}`))).toBe(`cart?c=${catId}&f=${F}`);
    } finally {
      vi.useRealTimers();
    }
  });
  it("ocean balls from the cart: star goes back to the cart with the list and its filter", async () => {
    expect(redirect(await call("ocean-choice", { Digits: "*" }, `d=${F}&n=cart&c=${catId}&f=${F}`))).toBe(`cart?c=${catId}&f=${F}`);
    expect(redirect(await call("ocean-choice", { Digits: "0" }, `d=${F}&n=cart&c=${catId}&f=${F}`))).toBe(`cart?c=${catId}&f=${F}`);
  });
});

/* HU7, remove screens (Hark's hand-off): "how many to remove" gave only the 2-second two-digit timer before the FIRST
   key. Now the usual no-key wait, and only a first key that can start a two-digit amount waits for a second. */
describe("HU7: how many to remove", () => {
  const D = "2026-12-16";
  let line = 0;
  let small = 0;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-29T17:00:00Z"));
    const [big] = await db.insert(schema.products).values({ categoryId: catId, name: "Popcorn Bag", priceCents: 100, quantity: 50, sortOrder: 20, active: true }).returning();
    const [few] = await db.insert(schema.products).values({ categoryId: catId, name: "Snow Cone Cup", priceCents: 100, quantity: 50, sortOrder: 21, active: true }).returning();
    h.session.data = {};
    await call("add", {}, `p=${big.id}&d=${D}&q=12`);
    await call("add", {}, `p=${few.id}&d=${D}&q=3`);
    line = big.id;
    small = few.id;
    vi.useRealTimers();
  });
  const itemOf = async (pid: number) => (await db.select().from(schema.orderItems)).find((x) => x.productId === pid)!;
  const setQty = async (pid: number, qty: number) => {
    const { eq } = await import("drizzle-orm");
    await db.update(schema.orderItems).set({ qty }).where(eq(schema.orderItems.productId, pid));
  };
  it("the first key gets the usual no-key wait, one key at a time (never the 2-second, 2-digit gather)", async () => {
    await setQty(line, 12);
    const it12 = await itemOf(line);
    const g = gather(await call("remove-qty", {}, `i=${it12.id}`));
    expect(g).toMatch(/numDigits="1"/);
    expect(g).not.toMatch(/timeout="2"/);
  });
  it("12 in the cart: 1 waits for a second digit, 1 then 0 removes 10", async () => {
    await setQty(line, 12);
    const it12 = await itemOf(line);
    const xml = await call("remove-qty-choice", { Digits: "1" }, `i=${it12.id}`);
    expect(gather(xml)).toMatch(/timeout="2"/);
    expect(gather(xml)).toContain(`k=1`);
    await call("remove-qty-choice", { Digits: "0" }, `i=${it12.id}&k=1`);
    expect((await itemOf(line)).qty).toBe(2);
  });
  it("12 in the cart: 5 removes 5 at once (no wait)", async () => {
    await setQty(line, 12);
    const it12 = await itemOf(line);
    const xml = await call("remove-qty-choice", { Digits: "5" }, `i=${it12.id}`);
    expect(xml).not.toMatch(/timeout="2"/);
    expect((await itemOf(line)).qty).toBe(7);
  });
  it("3 in the cart: 2 removes 2 at once; star goes back to the remove list", async () => {
    await setQty(small, 3);
    const it3 = await itemOf(small);
    expect(redirect(await call("remove-qty-choice", { Digits: "*" }, `i=${it3.id}`))).toBe("remove");
    const xml = await call("remove-qty-choice", { Digits: "2" }, `i=${it3.id}`);
    expect(xml).not.toMatch(/timeout="2"/);
    expect((await itemOf(small)).qty).toBe(1);
  });
});

/* Hotline Deep Check A items 37 and 38: 1 then star (while the list waits for a second digit) is star, never item 1. */
describe("Hotline A items 37 and 38: 1 then star goes back", () => {
  it("item 38: a list of 10 or more items, 1 then star: the categories menu, not item 1", async () => {
    expect(redirect(await call("category-choice", { Digits: "*" }, `c=${catId}&k=1`))).toBe("cats");
  });
  it("item 38: the jumping balloon list, 1 then star: the categories menu, not the Soft Hop", async () => {
    expect(redirect(await call("balloon-key2", { Digits: "*" }, `c=${catId}`))).toBe("cats");
  });
  it("item 37: the remove list of 10 or more, 1 then star: back to the cart, nothing removed", async () => {
    const before = (await db.select().from(schema.orderItems)).map((x) => `${x.id}:${x.qty}`).join(",");
    expect(redirect(await call("remove-choice", { Digits: "*" }, "k=1"))).toBe("cart");
    expect((await db.select().from(schema.orderItems)).map((x) => `${x.id}:${x.qty}`).join(",")).toBe(before);
  });
  it("item 37: how many to remove, 1 then star: back to the remove list, nothing removed", async () => {
    const rows = await db.select().from(schema.orderItems);
    const before = rows.map((x) => `${x.id}:${x.qty}`).join(",");
    expect(redirect(await call("remove-qty-choice", { Digits: "*" }, `i=${rows[0].id}&k=1`))).toBe("remove");
    expect((await db.select().from(schema.orderItems)).map((x) => `${x.id}:${x.qty}`).join(",")).toBe(before);
  });
});
