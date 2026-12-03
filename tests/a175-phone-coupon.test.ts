import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * A175 (Complete Rental System checklist p.29, Abraham's approved list Dec 3, 2026): coupon by phone keypad. Off to
 * start (phoneCouponOn); also needs Coupons on and the four new lines approved (drafts never play). Simulated calls.
 */
const h = vi.hoisted(() => ({ approved: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => {
  const o = await orig<typeof import("@/lib/ivr/prompts")>();
  const keys = ["phone_coupon_offer", "phone_coupon_enter", "phone_coupon_added", "phone_coupon_not_found"];
  return { ...o, loadPromptOverrides: async () => (h.approved ? Object.fromEntries(keys.map((k) => [k, { text: null, audioUrl: null, approvedAt: new Date() }])) : {}) };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { and, eq, lt } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { reserveItem } from "@/lib/orders";
import { ensureSession, updateSession } from "@/lib/ivr/session";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { PROMPTS } from "@/lib/ivr/prompts";

const set = (k: string, v: unknown) => saveSetting(k as never, v as never, null, "test");
let castle = 0;
let n = 0;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-13T17:00:00Z"));
  process.env.HUP_CALENDAR_NOW = "2027-01-13T17:00:00Z";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 5 }).returning();
  castle = p.id;
  await set("couponCodes", "1234 = $25\nSPRING = 10%");
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});
async function cartCall() {
  const sid = `CAcoupon${++n}`;
  const from = `+184555513${String(n).padStart(2, "0")}`;
  await ensureSession(sid, from);
  const r = await reserveItem({ orderId: null, productId: castle, qty: 1, eventDate: "2027-01-20", channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 600_000), callSid: sid } as never);
  if (!r.ok) throw new Error("not reserved");
  await updateSession(sid, { orderId: r.orderId, outcome: "carted", data: { dayOrderIds: [r.orderId], day: "2027-01-20" } });
  return { sid, from, id: r.orderId! };
}
const step = (c: { sid: string; from: string }, action: string, Digits?: string, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: c.sid, ...(Digits !== undefined ? { Digits } : {}) }, callSid: c.sid, from: c.from });
const discounts = (orderId: number) => db.select().from(schema.orderServices).where(and(eq(schema.orderServices.orderId, orderId), lt(schema.orderServices.amountCents, 0)));

describe("A175: coupon by phone keypad", () => {
  it("Off to start; the four lines are drafts", () => {
    expect(SETTING_DEFAULTS.phoneCouponOn).toBe(false);
    expect(SETTING_DEFAULTS.phoneCouponKey).toBe("7");
    for (const k of ["phone_coupon_offer", "phone_coupon_enter", "phone_coupon_added", "phone_coupon_not_found"] as const) expect(PROMPTS[k].pending).toBe(true);
  });

  it("not offered while Off, while Coupons are off, or while the lines wait for approval: key 7 is a wrong key, as today", async () => {
    const c = await cartCall();
    h.approved = true;
    await set("couponsOn", true);
    expect(await step(c, "cart")).not.toMatch(/coupon code/);
    expect(await step(c, "cart-choice", "7")).not.toMatch(/coupon-enter/);
    await set("phoneCouponOn", true);
    await set("couponsOn", false);
    expect(await step(c, "cart")).not.toMatch(/coupon code/);
    await set("couponsOn", true);
    h.approved = false;
    expect(await step(c, "cart")).not.toMatch(/coupon code/);
    expect(await step(c, "cart-choice", "7")).not.toMatch(/coupon-enter/);
    expect(await discounts(c.id)).toHaveLength(0);
  });

  it("On with the lines approved: the cart offers it; a numbers-only code from the list is added once; a wrong code twice goes back to the cart", async () => {
    h.approved = true;
    await set("phoneCouponOn", true);
    await set("couponsOn", true);
    const c = await cartCall();
    expect(await step(c, "cart")).toContain("To enter a coupon code, press 7.");
    expect(await step(c, "cart-choice", "7")).toMatch(/\/api\/voice\/coupon-enter/);
    expect(await step(c, "coupon-enter")).toContain("Please enter your coupon code on the keypad, then press the pound key.");
    // a wrong code: not found, asked again; a second wrong code: back to the cart
    const wrong1 = await step(c, "coupon-entered", "9999#");
    expect(wrong1).toContain("we could not find that coupon code");
    expect(wrong1).toMatch(/coupon-enter\?[^"]*r=1/);
    expect(await step(c, "coupon-entered", "8888#", "r=1")).toMatch(/\/api\/voice\/cart/);
    // the right code: $25 off the order, then the updated cart
    const ok = await step(c, "coupon-entered", "1234#");
    expect(ok).toContain("Your coupon was added to your order.");
    expect(ok).toMatch(/\/api\/voice\/cart\?[^"]*u=1/);
    const d = await discounts(c.id);
    expect(d).toHaveLength(1);
    expect(d[0].amountCents).toBe(-2500);
    // the same code again is not added twice
    expect(await step(c, "coupon-entered", "1234#")).toContain("we could not find that coupon code");
    expect(await discounts(c.id)).toHaveLength(1);
  });

  it("a letters code (SPRING) cannot be typed on a keypad; no key goes back to the cart", async () => {
    const c = await cartCall();
    expect(await step(c, "coupon-entered", "777464#")).toContain("we could not find that coupon code");
    expect(await step(c, "coupon-entered", "")).toMatch(/\/api\/voice\/cart/);
    expect(await discounts(c.id)).toHaveLength(0);
  });
});
