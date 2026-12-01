import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 2026 21:00 E13 / E14 (phone): a sold-out ocean balls set was still offered, and choosing it played
 * "Sorry, something went wrong. Let us head back to the main menu." then went to the cart (E13); with every set
 * switched off in Admin, "To add ocean balls, press 9." still played and 9 opened a menu with only the star line (E14).
 * Now only the sets still free that day are offered, and the offer plays only while one is left. No words changed. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAoc3", fromNumber: "+18455550177", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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

import { DELIVERY_SOMEONE_HOME } from "@/lib/delivery-someone-home";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS, RETIRED_PROMPTS } from "@/lib/ivr/prompts";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAoc3", ...body }, callSid: "CAoc3", from: "+18455550177" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

const OFFER = "To add ocean balls, press 9.";
const MENU = ["To add 200 balls for 10 dollars, press 1.", "To add 500 balls for 15 dollars, press 2.", "To add 700 balls for 20 dollars, press 3.", "To go back, press star."];
let balloon = 0;
let laser = 0;
const DAY = "2026-12-16";
const { eq } = await import("drizzle-orm");
const sets = async () => (await db.select().from(schema.products)).filter((p) => /\b(200|500|700)\b/.test(p.name));

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [b] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [l] = await db.insert(schema.categories).values({ name: "Paddle Boats", ivrDigit: 3, sortOrder: 3, active: true }).returning();
  balloon = (await db.insert(schema.products).values({ categoryId: b.id, name: "Soft Hop", priceCents: 10000, quantity: 5, active: true }).returning())[0].id;
  laser = (await db.insert(schema.products).values({ categoryId: l.id, name: "Paddle Boat", priceCents: 6000, quantity: 5, active: true }).returning())[0].id;
});
beforeEach(() => {
  h.session.orderId = null;
  h.session.data = {};
});


describe("E13 a set that is gone is not offered", () => {
  it("200 balls booked out for the day: the menu skips it, 1 is not valid, 2 still adds", async () => {
    const s200 = (await sets()).find((p) => /200/.test(p.name))!;
    await db.update(schema.products).set({ quantity: 1 }).where(eq(schema.products.id, s200.id));
    const [other] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: DAY, pickupDate: "2026-12-17", subtotalCents: 1000 }).returning();
    await db.insert(schema.orderItems).values({ orderId: other.id, productId: s200.id, qty: 1, unitPriceCents: 1000 });
    await call("add", {}, `p=${balloon}&d=${DAY}&q=1`);
    const menu = said(await call("ocean", {}, `d=${DAY}`));
    expect(menu).toEqual(MENU.slice(1));
    const one = await call("ocean-choice", { Digits: "1" }, `d=${DAY}`);
    expect(said(one)).toEqual(["Sorry, that is not a valid selection."]);
    expect(said(one).join(" ")).not.toMatch(/something went wrong/);
    const two = await call("ocean-choice", { Digits: "2" }, `d=${DAY}`);
    expect(said(two)[0]).toMatch(/^Successfully added to your cart: 500 ocean balls\.$/);
    await db.delete(schema.orderItems).where(eq(schema.orderItems.orderId, other.id));
    await db.update(schema.products).set({ quantity: 5 }).where(eq(schema.products.id, s200.id));
  });
});

describe("E14 every set switched off", () => {
  it("no offer after the balloon, none in the cart, and 9 is a wrong key", async () => {
    for (const x of await sets()) await db.update(schema.products).set({ active: false }).where(eq(schema.products.id, x.id));
    const add = await call("add", {}, `p=${balloon}&d=2026-12-30&q=1`);
    expect(redirect(add)).toBe("added-menu");
    expect(said(await call("cart"))).not.toContain(OFFER);
    const nine = await call("cart-choice", { Digits: "9" });
    expect(said(nine)).toEqual(["Sorry, that is not a valid selection."]);
    expect(redirect(await call("ocean", {}, `d=2026-12-30&n=cart`))).toBe("cart"); // reached anyway: back, no empty menu
    for (const x of await sets()) await db.update(schema.products).set({ active: true }).where(eq(schema.products.id, x.id));
  });
});
