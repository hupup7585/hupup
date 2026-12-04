import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * P-A (Hark for Abraham, Dec 4, 2026, 11:00 AM ET, approved): order status by the caller's number (Admin
 * "phoneOrderStatus", Off; every line a draft). Simulated calls: the offer only for a caller with an upcoming or recent
 * order, the order day, items, delivery window, paid or owed, safety rules signed or not; the nearest order first and
 * key 3 for the next; keys 1, 2, star, a wrong key; the switch off, a line still waiting, and pound while extensions
 * use it (nothing changes).
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CApa", fromNumber: "+18455550201", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  waiting: [] as string[],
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
vi.mock("@/lib/ivr/prompts", async (orig) => {
  const real = await orig<typeof import("@/lib/ivr/prompts")>();
  const { ORDER_STATUS_LINES } = await import("@/lib/ivr/order-status");
  // the order status lines as if Abraham approved them (they stay drafts in the code until he does)
  return {
    ...real,
    loadPromptOverrides: async () => Object.fromEntries(ORDER_STATUS_LINES.filter((k) => !h.waiting.includes(k)).map((k) => [k, { text: null, audioUrl: null, approvedAt: new Date() }])),
  };
});

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { ORDER_STATUS_LINES, windowTimes } from "@/lib/ivr/order-status";
import { calendarNow } from "@/lib/clock";
import { localISO } from "@/lib/jewish-calendar";
import { clearSettingsCache, saveSetting } from "@/lib/settings";

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: h.session.callSid, ...body }, callSid: h.session.callSid, from: h.session.fromNumber });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));
const OFFER = "For your order status, press 5.";
const OPTIONS = PROMPTS.order_status_options.text;
const NEXT = PROMPTS.order_status_next_option.text;

let castle = 0;
let boat = 0;
const daysFromToday = (n: number) => {
  const d = new Date(`${localISO(calendarNow())}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
async function customer(phone: string) {
  const [c] = await db.insert(schema.customers).values({ name: "Test Caller", phone } as never).returning();
  return c.id as number;
}
async function order(customerId: number, eventDate: string, status: string, totalCents: number, paidCents: number, lines: [number, number][], deliveryTime: string | null = null) {
  const [o] = await db.insert(schema.orders).values({ status, channel: "PHONE", eventDate, pickupDate: eventDate, subtotalCents: totalCents, totalCents, paidCents, customerId, deliveryTime } as never).returning();
  for (const [productId, qty] of lines) await db.insert(schema.orderItems).values({ orderId: o.id, productId, qty, unitPriceCents: 10000 } as never);
  return o.id as number;
}
async function signed(orderId: number) {
  await db.insert(schema.termsAcceptances).values({ orderId, termsVersion: "1", termsHash: "x", termsText: "Terms", method: "phone_key", acceptanceStatement: "pressed pound" } as never);
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  const [cat] = await db.insert(schema.categories).values({ name: "Rentals", sortOrder: 1 } as never).returning();
  castle = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 20000, quantity: 5 } as never).returning())[0].id;
  boat = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Paddle Boat", priceCents: 10000, quantity: 5 } as never).returning())[0].id;
  // caller 1: two upcoming orders (the nearer is paid and signed) and a cancelled one (never read)
  const one = await customer("+18455550201");
  const near = await order(one, "2027-06-06", "CONFIRMED", 40000, 40000, [[castle, 1], [boat, 2]], "9:00 AM – 12:00 PM");
  await signed(near);
  await order(one, "2027-06-20", "PENDING_PAYMENT", 20000, 5000, [[castle, 1]], "Mutze Shabbos, delivery from 7:15 PM");
  await order(one, "2027-06-01", "CANCELLED", 20000, 0, [[castle, 1]]);
  // caller 2: an order picked up two days ago (recent)
  const two = await customer("+18455550202");
  await order(two, daysFromToday(-2), "PICKED_UP", 20000, 20000, [[boat, 1]]);
  // caller 3: an order picked up long ago (not recent)
  const three = await customer("+18455550203");
  await order(three, "2026-01-04", "PICKED_UP", 20000, 20000, [[castle, 1]]);
});
/** key 5 as today: what it does with the order status switch off (P23 order info or line 6) */
async function today5() {
  const keep = h.session.data;
  await saveSetting("phoneOrderStatus" as never, false as never);
  clearSettingsCache();
  h.session.data = {};
  const r = redirect(await call("menu-choice", { Digits: "5" }));
  await saveSetting("phoneOrderStatus" as never, true as never);
  clearSettingsCache();
  h.session.data = keep;
  return r;
}
beforeEach(async () => {
  h.waiting = [];
  h.session.fromNumber = "+18455550201";
  h.session.data = {};
  await saveSetting("phoneOrderStatus" as never, true as never);
  await saveSetting("phoneOrderStatusKey" as never, "5" as never);
  clearSettingsCache();
});

describe("P-A: order status by caller number", () => {
  it("every line is a draft, with no contractions", () => {
    for (const k of ORDER_STATUS_LINES) {
      expect(PROMPTS[k].pending).toBe(true);
      expect(PROMPTS[k].text).not.toMatch(/\b\w+'(s|t|re|ll|ve|d|m)\b/i);
    }
  });
  it("switch Off (the default): no offer, key 5 as today", async () => {
    await saveSetting("phoneOrderStatus" as never, false as never);
    clearSettingsCache();
    expect(said(await call("menu", {}, "first=1")).join(" ")).not.toContain(OFFER);
    expect(redirect(await call("menu-choice", { Digits: "5" }))).toBe(await today5());
  });
  it("a line still waiting for words: no offer, key 5 as today", async () => {
    h.waiting = ["order_status_not_signed"];
    expect(said(await call("menu", {}, "first=1")).join(" ")).not.toContain(OFFER);
    expect(redirect(await call("menu-choice", { Digits: "5" }))).toBe(await today5());
  });
  it("caller with orders: the offer before the main menu, key 5 opens the nearest order", async () => {
    const x = said(await call("menu", {}, "first=1"));
    expect(x).toContain(OFFER);
    expect(x.indexOf(OFFER)).toBeLessThan(x.findIndex((l) => /press 1/.test(l)));
    expect(redirect(await call("menu-choice", { Digits: "5" }))).toBe("order-status?i=0");
    expect(said(await call("order-status", {}, "i=0"))).toEqual([
      "Your order for Sunday, June sixth includes 1 Castle and 2 Paddle Boats.",
      "Delivery is between 9 AM and 12 PM.",
      "Your order is fully paid.",
      "The safety rules are signed.",
      NEXT,
      OPTIONS,
    ]);
  });
  it("key 3: the next order (balance owed, Mutze time, not signed); no next key after the last", async () => {
    await call("menu", {}, "first=1");
    expect(redirect(await call("order-status-choice", { Digits: "3" }, "i=0"))).toBe("order-status?i=1");
    expect(said(await call("order-status", {}, "i=1"))).toEqual([
      "Your order for Sunday, June twentieth includes 1 Castle.",
      "Delivery is from 7:15 PM.",
      "There is a balance of 150 dollars still due.",
      "The safety rules are not signed yet.",
      OPTIONS,
    ]);
    // key 3 on the last order is not a choice
    const x = await call("order-status-choice", { Digits: "3" }, "i=1");
    expect(redirect(x)).toBe("order-status-options?i=1");
  });
  it("keys 1, 2 and star", async () => {
    await call("menu", {}, "first=1");
    expect(redirect(await call("order-status-choice", { Digits: "1" }, "i=0"))).toBe("order-status?i=0");
    expect(redirect(await call("order-status-choice", { Digits: "2" }, "i=0"))).toBe("ring?k=4");
    expect(redirect(await call("order-status-choice", { Digits: "*" }, "i=0"))).toBe("menu");
  });
  it("a recent order (picked up two days ago) counts; one long ago does not", async () => {
    h.session.fromNumber = "+18455550202";
    expect(said(await call("menu", {}, "first=1"))).toContain(OFFER);
    expect(said(await call("order-status", {}, "i=0"))[0]).toBe(`Your order for ${(await import("@/lib/ivr/flow")).spokenDate(daysFromToday(-2))} includes 1 Paddle Boat.`);
    h.session.fromNumber = "+18455550203";
    h.session.data = {};
    expect(said(await call("menu", {}, "first=1"))).not.toContain(OFFER);
    expect(redirect(await call("menu-choice", { Digits: "5" }))).toBe(await today5());
  });
  it("a hidden number or no customer: no offer", async () => {
    h.session.fromNumber = "+18455550299";
    expect(said(await call("menu", {}, "first=1"))).not.toContain(OFFER);
  });
  it("pound as the key: the offer says pound, and pound opens it", async () => {
    await saveSetting("phoneOrderStatusKey" as never, "#" as never);
    clearSettingsCache();
    expect(said(await call("menu", {}, "first=1"))).toContain("For your order status, press pound.");
    expect(redirect(await call("menu-choice", { Digits: "#" }))).toBe("order-status?i=0");
    expect(redirect(await call("menu-choice", { Digits: "5" }))).toBe(await today5());
  });
  it("the delivery window read from the label", () => {
    expect(windowTimes("9:00 AM – 12:00 PM")).toEqual({ from: "9 AM", to: "12 PM" });
    expect(windowTimes("Mutze Shabbos, delivery from 7:15 PM")).toEqual({ from: "7:15 PM" });
    expect(windowTimes("morning")).toBeNull();
  });
});
