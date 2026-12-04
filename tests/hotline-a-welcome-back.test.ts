import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A (Dec 1, 2026), items 42 and 43: welcome back. Simulated calls on an in-memory database. */
const h = vi.hoisted(() => ({ session: { callSid: "CAhwb", fromNumber: "+18455550471", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" } }));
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
import { eq } from "drizzle-orm";
import { handleVoice } from "@/lib/ivr/flow";
import { reserveItem } from "@/lib/orders";

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-29T17:00:00Z"));
});
afterAll(() => vi.useRealTimers());

let n = 0;
const sid = () => `CAhwb${n}`;
const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: sid(), ...body }, callSid: sid(), from: h.session.fromNumber });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&")).join(" ");
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

/** A last call from this number that left these items in the cart (released). */
async function lastCall(from: string, lines: { productId: number; qty: number }[], eventDate: string, pickupDate: string) {
  const old = `CAoldA${Math.random()}`;
  await db.insert(schema.callSessions).values({ callSid: old, fromNumber: from, startedAt: new Date(Date.now() - 86_400_000) });
  const [o] = await db.insert(schema.orders).values({ status: "CANCELLED", channel: "PHONE", eventDate, pickupDate, callSid: old }).returning();
  await db.insert(schema.orderItems).values(lines.map((l) => ({ orderId: o.id, productId: l.productId, qty: l.qty, unitPriceCents: 1000 })));
  await db.update(schema.callSessions).set({ data: { cartLeft: [o.id] } }).where(eq(schema.callSessions.callSid, old));
}

beforeEach(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  n++;
  h.session.callSid = sid();
  h.session.data = {};
  h.session.orderId = null;
});

describe("item 42: welcome back says plurals and count-named add-ons right", () => {
  it("'2 paddle boats' (never '2 Paddle Boat') and '500 Ocean Balls' (never 'one 500 Ocean Balls')", async () => {
    h.session.fromNumber = "+18455550472";
    const [c] = await db.insert(schema.categories).values({ name: "Paddle Boats A42", sortOrder: 3, active: true }).returning();
    const [boat] = await db.insert(schema.products).values({ categoryId: c.id, name: "Paddle Boat", priceCents: 10000, quantity: 5, active: true }).returning();
    const [balls] = await db.insert(schema.products).values({ categoryId: c.id, name: "500 Ocean Balls", priceCents: 1500, quantity: 5, active: true }).returning();
    await lastCall(h.session.fromNumber, [{ productId: boat.id, qty: 2 }, { productId: balls.id, qty: 1 }], "2026-12-22", "2026-12-23");
    const text = said(await call("resume"));
    expect(text).toContain("2 Paddle Boats");
    expect(text).not.toMatch(/2 Paddle Boat(?!s)/);
    expect(text).toContain("500 Ocean Balls");
    expect(text).not.toContain("one 500 Ocean Balls");
  });
});

describe("item 43: welcome back names every item no longer free", () => {
  it("two old items taken meanwhile: both named (the approved just-booked line), then the item taken menu for the first", async () => {
    h.session.fromNumber = "+18455550473";
    const [c] = await db.insert(schema.categories).values({ name: "Balloons A43", sortOrder: 1, active: true }).returning();
    const [a] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle A43", priceCents: 10000, quantity: 1, active: true }).returning();
    const [b] = await db.insert(schema.products).values({ categoryId: c.id, name: "Slide A43", priceCents: 10000, quantity: 1, active: true }).returning();
    const date = "2026-12-23";
    for (const p of [a.id, b.id]) {
      const r = await reserveItem({ orderId: null, productId: p, qty: 1, eventDate: date, channel: "POS", status: "CONFIRMED" });
      expect(r.ok).toBe(true);
    }
    await lastCall(h.session.fromNumber, [{ productId: a.id, qty: 1 }, { productId: b.id, qty: 1 }], date, "2026-12-24");
    await call("resume-choice", { Digits: "1" });
    const xml = await call("resume-items");
    expect(said(xml)).toContain("Oh no, someone just grabbed the last Castle A43 for that date.");
    expect(said(xml)).toContain("Oh no, someone just grabbed the last Slide A43 for that date.");
    expect(redirect(xml)).toBe(`booked?p=${a.id}&d=${date}`);
  });
});

// Abraham's Dec 3, 2026 phone batch changed the starting value; this file checks the behavior before it
import { beforeAll as batchBefore } from "vitest";
batchBefore(async () => {
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("resumeTakenEach" as never, false as never); // P12 (Dec 3, 2026): this test checks the behavior before it
});
