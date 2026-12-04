import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Phone idea #6, add items to an existing order (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off; needs Abraham's approval):
 * key 7 in the P-A order status notes the order, tells staff and rings customer service to add the item.
 * Harness from pa-order-status.
 * P-A (Hark for Abraham, Dec 4, 2026, 11:00 AM ET, approved): order status by the caller's number (Admin
 * "phoneOrderStatus", Off; every line a draft). Simulated calls: the offer only for a caller with an upcoming or recent
 * order, the order day, items, delivery window, paid or owed, safety rules signed or not; the nearest order first and
 * key 3 for the next; keys 1, 2, star, a wrong key; the switch off, a line still waiting, and pound while extensions
 * use it (nothing changes).
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CApa6", fromNumber: "+18455550601", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  waiting: [] as string[],
  mail: [] as { to: string; subject: string; body: string }[],
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async (to: string, subject: string, body: string) => (h.mail.push({ to, subject, body }), { sent: true }) }));
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) =>
    Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => {
  const real = await orig<typeof import("@/lib/ivr/prompts")>();
  const { ORDER_STATUS_LINES } = await import("@/lib/ivr/order-status");
  const { RS_LINES } = await import("@/lib/ivr/reschedule");
  // the order status lines as if Abraham approved them (they stay drafts in the code until he does)
  return {
    ...real,
    loadPromptOverrides: async () => Object.fromEntries([...ORDER_STATUS_LINES, "add_option", "add_connect"].filter((k) => !h.waiting.includes(k)).map((k) => [k, { text: null, audioUrl: null, approvedAt: new Date() }])),
  };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { ORDER_STATUS_LINES, windowTimes } from "@/lib/ivr/order-status";
import { calendarNow } from "@/lib/clock";
import { localISO } from "@/lib/jewish-calendar";
import { clearSettingsCache, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";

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

let main = 0;
let past = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  process.env.ADMIN_EMAIL = "owner@example.com";
  const [cat] = await db.insert(schema.categories).values({ name: "Rentals", sortOrder: 1 } as never).returning();
  castle = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 20000, quantity: 2 } as never).returning())[0].id;
  boat = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Paddle Boat", priceCents: 10000, quantity: 5 } as never).returning())[0].id;
  const one = await customer("+18455550601");
  main = await order(one, "2026-12-14", "CONFIRMED", 40000, 40000, [[castle, 1], [boat, 2]]);
  past = await order(one, "2026-11-15", "PICKED_UP", 20000, 20000, [[castle, 1]]);
});
beforeEach(async () => {
  h.waiting = [];
  h.mail = [];
  h.session.data = {};
  await saveSetting("phoneOrderStatus" as never, true as never);
  await saveSetting("phoneAddToOrder" as never, "customer_service" as never);
  clearSettingsCache();
});
const OPT = PROMPTS.add_option.text;
async function statusOf(i: number) {
  await call("menu", {}, "first=1");
  return call("order-status", {}, `i=${i}`);
}

describe("idea #6: add an item to an order", () => {
  it("is off; email; its lines are drafts", () => {
    expect(SETTING_DEFAULTS.phoneAddToOrder).toBe("off");
    expect(SETTING_DEFAULTS.phoneAddToOrderAlert).toBe("email");
    expect((PROMPTS.add_option as { pending?: boolean }).pending).toBe(true);
    expect((PROMPTS.add_connect as { pending?: boolean }).pending).toBe(true);
  });

  it("an upcoming booked order: key 7 is offered; key 7 notes it, emails staff and rings customer service", async () => {
    expect(said(await statusOf(0))).toContain(OPT);
    const xml = await call("order-status-choice", { Digits: "7" }, "i=0&a=1");
    expect(said(xml)).toContain(PROMPTS.add_connect.text);
    expect(redirect(xml)).toBe("ring?k=4");
    expect(h.session.data.addReq).toMatchObject({ orderId: main });
    expect(h.mail[0]?.body).toContain(`wants to add an item to order ${main}`);
  });

  it("an order already picked up: no key 7", async () => {
    expect(past).toBeGreaterThan(0);
    expect(said(await statusOf(1))).not.toContain(OPT);
  });

  it("off, or a line waiting: no key 7; key 7 then does nothing new", async () => {
    await saveSetting("phoneAddToOrder" as never, "off" as never);
    clearSettingsCache();
    expect(said(await statusOf(0))).not.toContain(OPT);
    expect(redirect(await call("order-status-choice", { Digits: "7" }, "i=0"))).toBe("order-status-options?i=0");
    await saveSetting("phoneAddToOrder" as never, "customer_service" as never);
    clearSettingsCache();
    h.waiting = ["add_connect"];
    expect(said(await statusOf(0))).not.toContain(OPT);
  });
});
