import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026 05:58 (M66 NOT FIXED for a checked-out cart): past the same-day cut-off at a payment step,
   the other days of a booking already checked out (Payment pending) go back to the cart: the cart reads them, they can
   be added to again (never "no longer available" for the caller's own day). One whose items were taken stays out. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAm66b", fromNumber: "+18455550667", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }, cur?: Record<string, unknown>) => {
    const { data, ...rest } = patch;
    Object.assign(h.session, rest);
    if (data) h.session.data = { ...h.session.data, ...data };
    if (cur && cur !== h.session) Object.assign(cur, h.session);
  },
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));

import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { addDays, todayISO } from "@/lib/dates";
import { localISO } from "@/lib/jewish-calendar";
import { reserveItem } from "@/lib/orders";

const PINNED = process.env.HUP_CALENDAR_NOW;
afterAll(() => void (process.env.HUP_CALENDAR_NOW = PINNED));
const LINE = "Sorry, it is too late to book for today. Please choose another day.";
const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAm66b", ...body }, callSid: "CAm66b", from: "+18455550667" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const status = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].status;

// A Monday (no Shabbes or Yom Tov involved): 3:45 PM is past the 3:30 PM cut-off, 10:00 AM is before it
const LATE = "2027-01-11T20:45:00.000Z";
const EARLY = "2027-01-11T15:00:00.000Z";
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date(LATE));
const today = todayISO();
const tomorrow = addDays(today, 1);
let pid = 0;
const sameDay = (iso: string) => localISO(new Date(iso)) === today;
afterAll(() => void vi.useRealTimers());

async function cart(days: string[]) {
  const ids: number[] = [];
  for (const d of days) {
    const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: d, channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 10 * 60_000), callSid: "CAm66b" });
    if (!r.ok) throw new Error("no hold");
    ids.push(r.orderId);
  }
  h.session.orderId = ids[0];
  h.session.data = { dayOrderIds: ids };
  return ids;
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  pid = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle Bouncer", priceCents: 12000, quantity: 20, active: true }).returning())[0].id;
});
beforeEach(() => {
  h.session.orderId = null;
  h.session.data = {};
});

describe("M66 for a checked-out cart", () => {
  it("phonepay-go past the cut-off: today out, tomorrow back in the cart (HOLD, no payment group), cart reads it, more can be added", async () => {
    if (!sameDay(LATE)) return;
    const [t, n] = await cart([today, tomorrow]);
    await db.update(schema.orders).set({ status: "PENDING_PAYMENT", paymentGroupId: t, totalCents: 13000, deliveryFeeCents: 0, taxCents: 1000 }).where(inArray(schema.orders.id, [t, n]));
    process.env.HUP_CALENDAR_NOW = LATE;
    const xml = await call("phonepay-go", {}, `o=${t}`);
    expect(said(xml)).toContain(LINE);
    expect(await status(t)).toBe("CANCELLED");
    expect(await status(n)).toBe("HOLD");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, n));
    expect(o.paymentGroupId).toBeNull();
    expect(o.holdExpiresAt!.getTime()).toBeGreaterThan(Date.now());
    expect(said(await call("cart"))).not.toMatch(/cart is empty/i);
    const add = await call("add", {}, `p=${pid}&d=${tomorrow}&q=1`);
    expect(redirect(add) ?? "").not.toMatch(/^booked/);
  });
  it("a checked-out day whose hold ended and whose item was taken meanwhile stays out of the cart", async () => {
    if (!sameDay(LATE)) return;
    await db.update(schema.products).set({ quantity: 1 }).where(eq(schema.products.id, pid));
    const [t] = await cart([today]);
    const [n] = (await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: tomorrow, pickupDate: addDays(tomorrow, 1), holdExpiresAt: new Date(Date.now() - 60_000), callSid: "CAm66b", subtotalCents: 12000, totalCents: 12000 }).returning());
    await db.insert(schema.orderItems).values({ orderId: n.id, productId: pid, qty: 1, unitPriceCents: 12000 });
    // another customer booked the last unit for tomorrow meanwhile
    const [other] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "WEB", eventDate: tomorrow, pickupDate: addDays(tomorrow, 1), subtotalCents: 12000, totalCents: 12000 }).returning();
    await db.insert(schema.orderItems).values({ orderId: other.id, productId: pid, qty: 1, unitPriceCents: 12000 });
    h.session.data = { dayOrderIds: [t, n.id] };
    process.env.HUP_CALENDAR_NOW = LATE;
    await call("phonepay-go", {}, `o=${t}`);
    expect(await status(n.id)).not.toBe("HOLD");
    await db.update(schema.products).set({ quantity: 20 }).where(eq(schema.products.id, pid));
  });
});
