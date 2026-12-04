import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Phone idea #7, pay the amount owed by phone (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off): key 4 in the
 * P-A order status pays an order still waiting for payment with the usual card steps. Harness from pa-order-status.
 * P-A (Hark for Abraham, Dec 4, 2026, 11:00 AM ET, approved): order status by the caller's number (Admin
 * "phoneOrderStatus", Off; every line a draft). Simulated calls: the offer only for a caller with an upcoming or recent
 * order, the order day, items, delivery window, paid or owed, safety rules signed or not; the nearest order first and
 * key 3 for the next; keys 1, 2, star, a wrong key; the switch off, a line still waiting, and pound while extensions
 * use it (nothing changes).
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CApa7", fromNumber: "+18455550701", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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
    loadPromptOverrides: async () => Object.fromEntries([...ORDER_STATUS_LINES, "order_status_pay_option"].filter((k) => !h.waiting.includes(k)).map((k) => [k, { text: null, audioUrl: null, approvedAt: new Date() }])),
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

let paid = 0;
let owed = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  const [cat] = await db.insert(schema.categories).values({ name: "Rentals", sortOrder: 1 } as never).returning();
  castle = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 20000, quantity: 5 } as never).returning())[0].id;
  boat = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Paddle Boat", priceCents: 10000, quantity: 5 } as never).returning())[0].id;
  const one = await customer("+18455550701");
  paid = await order(one, "2027-06-06", "CONFIRMED", 40000, 40000, [[castle, 1], [boat, 2]]);
  owed = await order(one, "2027-06-20", "PENDING_PAYMENT", 20000, 0, [[castle, 1]]);
});
beforeEach(async () => {
  h.waiting = [];
  h.session.data = {};
  await saveSetting("phoneOrderStatus" as never, true as never);
  await saveSetting("phonePayBalance" as never, "order_status" as never);
  clearSettingsCache();
});
const PAY = PROMPTS.order_status_pay_option.text;
async function statusOf(i: number) {
  await call("menu", {}, "first=1");
  return call("order-status", {}, `i=${i}`);
}

describe("idea #7: pay the amount owed from the order status", () => {
  it("is off; its line is a draft", async () => {
    expect(SETTING_DEFAULTS.phonePayBalance).toBe("off");
    expect((PROMPTS.order_status_pay_option as { pending?: boolean }).pending).toBe(true);
  });

  it("a paid order: no pay key", async () => {
    const xml = await statusOf(0);
    expect(said(xml).join(" ")).not.toContain(PAY);
    expect(xml).not.toMatch(/[?;]p=1/); // ("np=1" is the repeat count)
  });

  it("an order waiting for payment: the pay key; key 4 goes to the usual card steps for that order", async () => {
    const xml = await statusOf(1);
    expect(said(xml)).toContain(PAY);
    expect(said(xml).indexOf(PAY)).toBeLessThan(said(xml).indexOf(OPTIONS));
    const r = redirect(await call("order-status-choice", { Digits: "4" }, "i=1&p=1"));
    expect(r).toBe(`phonepay-go?o=${owed}`);
  });

  it("the options again keep the pay key; a wrong key keeps it too", async () => {
    expect(said(await call("order-status-options", {}, "i=1&p=1"))).toContain(PAY);
    expect(redirect(await call("order-status-choice", { Digits: "9" }, "i=1&p=1"))).toBe("order-status-options?i=1&p=1");
  });

  it("off, or the line waiting for Abraham: no pay key, and key 4 does nothing new", async () => {
    await saveSetting("phonePayBalance" as never, "off" as never);
    clearSettingsCache();
    expect(said(await statusOf(1))).not.toContain(PAY);
    expect(redirect(await call("order-status-choice", { Digits: "4" }, "i=1"))).toBe("order-status-options?i=1");
    await saveSetting("phonePayBalance" as never, "order_status" as never);
    clearSettingsCache();
    h.waiting = ["order_status_pay_option"];
    expect(said(await statusOf(1))).not.toContain(PAY);
  });

  it("key 4 checks again: an order paid in the meantime goes back to the order status", async () => {
    await statusOf(1);
    await db.update(schema.orders).set({ status: "CONFIRMED", paidCents: 20000 } as never).where(eq(schema.orders.id, owed));
    expect(redirect(await call("order-status-choice", { Digits: "4" }, "i=1&p=1"))).toBe("order-status?i=1");
    expect(paid).toBeGreaterThan(0);
  });
});
