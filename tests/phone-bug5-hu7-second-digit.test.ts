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
