import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Phone idea #5, reschedule by phone (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off; needs Abraham's approval):
 * key 6 in the P-A order status moves the order to a date free for the whole order (request to staff, or move now).
 * Harness from pa-order-status.
 * P-A (Hark for Abraham, Dec 4, 2026, 11:00 AM ET, approved): order status by the caller's number (Admin
 * "phoneOrderStatus", Off; every line a draft). Simulated calls: the offer only for a caller with an upcoming or recent
 * order, the order day, items, delivery window, paid or owed, safety rules signed or not; the nearest order first and
 * key 3 for the next; keys 1, 2, star, a wrong key; the switch off, a line still waiting, and pound while extensions
 * use it (nothing changes).
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CApa5", fromNumber: "+18455550501", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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
    loadPromptOverrides: async () => Object.fromEntries([...ORDER_STATUS_LINES, ...RS_LINES].filter((k) => !h.waiting.includes(k)).map((k) => [k, { text: null, audioUrl: null, approvedAt: new Date() }])),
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

let soon = 0;
let main = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  process.env.ADMIN_EMAIL = "owner@example.com";
  const [cat] = await db.insert(schema.categories).values({ name: "Rentals", sortOrder: 1 } as never).returning();
  castle = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 20000, quantity: 2 } as never).returning())[0].id;
  boat = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Paddle Boat", priceCents: 10000, quantity: 5 } as never).returning())[0].id;
  const one = await customer("+18455550501");
  soon = await order(one, "2026-11-18", "CONFIRMED", 20000, 20000, [[castle, 1]]);
  main = await order(one, "2026-12-14", "CONFIRMED", 40000, 40000, [[castle, 1], [boat, 2]]);
  // another customer has both castles on Monday, December 28
  const other = await customer("+18455550599");
  await order(other, "2026-12-28", "CONFIRMED", 40000, 40000, [[castle, 2]]);
});
beforeEach(async () => {
  h.waiting = [];
  h.mail = [];
  h.session.data = {};
  await saveSetting("phoneOrderStatus" as never, true as never);
  await saveSetting("phoneReschedule" as never, "request" as never);
  clearSettingsCache();
});
const OPT = PROMPTS.rs_option.text;
async function statusOf(i: number) {
  await call("menu", {}, "first=1");
  return call("order-status", {}, `i=${i}`);
}
const dateOf = async (id: number) => (await db.select({ d: schema.orders.eventDate, p: schema.orders.pickupDate }).from(schema.orders).where(eq(schema.orders.id, id)))[0];

describe("idea #5: move an order to another date", () => {
  it("is off; 2 days; email; every line a draft with no contractions", () => {
    expect(SETTING_DEFAULTS.phoneReschedule).toBe("off");
    expect(SETTING_DEFAULTS.phoneRescheduleMinDays).toBe("2");
    expect(SETTING_DEFAULTS.phoneRescheduleAlert).toBe("email");
    for (const k of ["rs_option", "rs_enter", "rs_free", "rs_not_free", "rs_requested", "rs_moved"] as const) {
      expect((PROMPTS[k] as { pending?: boolean }).pending).toBe(true);
      expect(PROMPTS[k].text).not.toMatch(/\b\w+'(t|s|re|ll|ve|d)\b/i);
    }
  });

  it("an order too soon (tomorrow) is not offered; one far enough ahead is", async () => {
    expect(said(await statusOf(0))).not.toContain(OPT);
    expect(said(await statusOf(1))).toContain(OPT);
    expect(redirect(await call("order-status-choice", { Digits: "6" }, "i=1&r=1"))).toBe("rs-date?i=1");
    expect(said(await call("rs-date", {}, "i=1"))).toContain(PROMPTS.rs_enter.text);
  });

  it("request: a free date, key 1: nothing on the order changes, staff get an email, the caller hears the request line", async () => {
    await statusOf(1);
    const got = await call("rs-date-got", { Digits: "1221" }, "i=1");
    expect(said(got).join(" ")).toMatch(/^That date is available for your whole order\. To move your order to Monday, December twenty-first, press 1\. To choose another date, press 2\. To go back, press star\./);
    expect(got).toContain("rs-confirm?i=1&amp;d=2026-12-21");
    const done = await call("rs-confirm", { Digits: "1" }, "i=1&d=2026-12-21");
    expect(said(done).join(" ")).toContain("We received your request to move your order to Monday, December twenty-first.");
    expect((await dateOf(main)).d).toBe("2026-12-14");
    expect(h.mail[0]?.to).toBe("owner@example.com");
    expect(h.mail[0]?.body).toContain(`asks by phone to move order ${main} to 2026-12-21`);
  });

  it("a date not free for the whole order: the not free line and the date again", async () => {
    await statusOf(1);
    const got = await call("rs-date-got", { Digits: "1228" }, "i=1");
    expect(said(got).join(" ")).toContain("Monday, December twenty-eighth is not available for your whole order.");
    expect(redirect(got)).toBe("rs-date?i=1&n=1");
    expect(redirect(await call("rs-date-got", { Digits: "1228" }, "i=1&n=2"))).toBe("order-status?i=1");
  });

  it("move: key 1 moves the order now (pickup with it) and tells staff", async () => {
    await saveSetting("phoneReschedule" as never, "move" as never);
    clearSettingsCache();
    await statusOf(1);
    const done = await call("rs-confirm", { Digits: "1" }, "i=1&d=2026-12-21");
    expect(said(done).join(" ")).toContain("Your order is now on Monday, December twenty-first.");
    expect((await dateOf(main)).d).toBe("2026-12-21");
    expect((await dateOf(main)).p >= "2026-12-21").toBe(true);
    expect(h.mail[0]?.body).toContain(`Order ${main} was moved by phone from 2026-12-14 to 2026-12-21`);
  });

  it("off, or a line waiting for Abraham: no key 6", async () => {
    await saveSetting("phoneReschedule" as never, "off" as never);
    clearSettingsCache();
    expect(said(await statusOf(1))).not.toContain(OPT);
    await saveSetting("phoneReschedule" as never, "request" as never);
    clearSettingsCache();
    h.waiting = ["rs_moved"];
    expect(said(await statusOf(1))).not.toContain(OPT);
    expect(redirect(await call("order-status-choice", { Digits: "6" }, "i=1&r=1"))).toBe("order-status?i=1");
  });
});
