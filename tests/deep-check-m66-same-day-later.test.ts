import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Deep check M66 (Abraham, Nov 27, 2026, 10:10 AM: the line approved and recorded): when the same-day cut-off (3:30 PM;
 * chatzos on Friday) passes later in the call, at checkout, adding an item, keep shopping and payment the caller hears
 * "Sorry, it is too late to book for today. Please choose another day." and goes back to the date step for that item;
 * the rest of the cart is kept. Simulated calls on fixed dates (Tue Dec 1 and Fri Dec 4, 2026). */
const h = vi.hoisted(() => ({
  session: { callSid: "CAm66", fromNumber: "+18455550466", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "carted", startedAt: new Date() },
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
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: false, reason: "outside" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { reserveItem } from "@/lib/orders";

const LINE = "Sorry, it is too late to book for today. Please choose another day.";
const call = (action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAm66", ...body }, callSid: "CAm66", from: "+18455550466" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const at = (iso: string) => (process.env.HUP_CALENDAR_NOW = new Date(iso).toISOString());
const status = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].status;
let pid = 0;
const hold = async (date: string) => {
  const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: date, channel: "PHONE", status: "HOLD", callSid: "CAm66" });
  if (!r.ok) throw new Error("no hold");
  return r.orderId;
};
const cartOf = async (...dates: string[]) => {
  const ids: number[] = [];
  for (const d of dates) ids.push(await hold(d));
  h.session.orderId = ids[0];
  h.session.outcome = "carted";
  h.session.data = { name: "Sara Klein", address: "12 Forest Road, Monroe, NY 10950", phone: "+18455550466", termsAccepted: true, dayOrderIds: ids, day: dates[0] };
  return ids;
};

beforeEach(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  if (!pid) {
    const c = (await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning())[0].id;
    pid = (await db.insert(schema.products).values({ categoryId: c, name: "Castle Bouncer", priceCents: 12000, quantity: 50, active: true }).returning())[0].id;
  }
});
afterAll(() => {
  delete process.env.HUP_CALENDAR_NOW;
});

describe("deep check M66: the same-day cut-off later in the call", () => {
  it("checkout at 4 PM with today in the cart: the line, the date step for that item; the other day is kept", async () => {
    at("2026-12-01T21:00:00Z"); // Tue 4:00 PM ET
    const [today, later] = await cartOf("2026-12-01", "2026-12-03");
    const xml = await call("finalize");
    expect(said(xml)).toContain(LINE);
    expect(redirect(xml)).toBe(`date?p=${pid}`);
    expect(await status(today)).toBe("CANCELLED");
    expect(await status(later)).toBe("HOLD");
  });
  it("checkout at 3 PM: no line, checkout goes on", async () => {
    at("2026-12-01T20:00:00Z"); // Tue 3:00 PM ET
    await cartOf("2026-12-01");
    const xml = await call("finalize");
    expect(said(xml)).not.toContain(LINE);
    expect(redirect(xml)).toBe("addr-outside"); // past the cut-off check (the address is mocked outside the area)
  });
  it("Friday after chatzos: the line at checkout", async () => {
    at("2026-12-04T17:30:00Z"); // Fri 12:30 PM ET, after chatzos
    await cartOf("2026-12-04");
    const xml = await call("finalize");
    expect(said(xml)).toContain(LINE);
    expect(redirect(xml)).toBe(`date?p=${pid}`);
  });
  it("adding an item for today after the cut-off: the line, nothing added", async () => {
    at("2026-12-01T21:00:00Z");
    const [later] = await cartOf("2026-12-03");
    const before = (await db.select().from(schema.orderItems)).length;
    const xml = await call("add", {}, { p: String(pid), d: "2026-12-01" });
    expect(said(xml)).toContain(LINE);
    expect(redirect(xml)).toBe(`date?p=${pid}`);
    expect((await db.select().from(schema.orderItems)).length).toBe(before);
    expect(await status(later)).toBe("HOLD");
  });
  it("keep shopping (cart key 2) with today in the cart after the cut-off: the line, the date step", async () => {
    at("2026-12-01T21:00:00Z");
    await cartOf("2026-12-01");
    const xml = await call("cart-choice", { Digits: "2" });
    expect(said(xml)).toContain(LINE);
    expect(redirect(xml)).toBe(`date?p=${pid}`);
  });
  it("keep shopping before the cut-off: the categories menu as before", async () => {
    at("2026-12-01T20:00:00Z");
    await cartOf("2026-12-01");
    expect(redirect(await call("cart-choice", { Digits: "2" }))).toBe("cats");
  });
  it("payment after the cut-off (booking placed, not paid): back to the cart, the line, the date step", async () => {
    at("2026-12-01T21:00:00Z");
    const [today, later] = await cartOf("2026-12-01", "2026-12-03");
    await db.update(schema.orders).set({ status: "PENDING_PAYMENT", totalCents: 13000, paymentGroupId: today }).where(eq(schema.orders.id, today));
    await db.update(schema.orders).set({ status: "PENDING_PAYMENT", totalCents: 13000, paymentGroupId: today }).where(eq(schema.orders.id, later));
    h.session.outcome = "checked_out";
    const xml = await call("paylink-choice", { Digits: "1" }, { o: String(today) });
    expect(said(xml)).toContain(LINE);
    expect(redirect(xml)).toBe(`date?p=${pid}`);
    expect(await status(today)).toBe("CANCELLED");
    expect(await status(later)).toBe("HOLD"); // back in the cart, to be checked out again
    expect(h.session.outcome).toBe("carted");
  });
});
