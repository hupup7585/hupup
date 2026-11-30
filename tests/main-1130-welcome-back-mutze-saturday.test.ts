import { beforeEach, describe, expect, it, vi } from "vitest";

/* Main session, Nov 30: welcome back left out a cart for a Mutze Shabbos Saturday the phone itself booked (Chanukah
 * Saturday night, delivered after the zman, picked up Sunday): the resume list dropped every closed day, Saturday
 * included. Simulated calls on an in-memory database. */
const h = vi.hoisted(() => ({ session: { callSid: "CAmz", fromNumber: "+18455550480", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" } }));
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
import { afterAll as pinAfterAll, beforeAll as pinBeforeAll } from "vitest";
// Deep check Nov 30 W (time bomb): the bookings below are dated in Dec 2026, so the clock is pinned (the real clock made
// them past days, or their holds and staff holds ended, from early to late December)
pinBeforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-29T17:00:00Z"));
});
pinAfterAll(() => vi.useRealTimers());

let n = 0;
const sid = () => `CAmz${n}`;
const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: sid(), ...body }, callSid: sid(), from: h.session.fromNumber });

/** A last call from this number that left these items in the cart (released). */
async function lastCall(from: string, lines: { productId: number; qty: number }[], eventDate: string, pickupDate: string) {
  const old = `CAold${Math.random()}`;
  await db.insert(schema.callSessions).values({ callSid: old, fromNumber: from, startedAt: new Date(Date.now() - 86_400_000) });
  const [o] = await db.insert(schema.orders).values({ status: "CANCELLED", channel: "PHONE", eventDate, pickupDate, callSid: old }).returning();
  await db.insert(schema.orderItems).values(lines.map((l) => ({ orderId: o.id, productId: l.productId, qty: l.qty, unitPriceCents: 1000 })));
  await db.update(schema.callSessions).set({ data: { cartLeft: [o.id] } }).where(eq(schema.callSessions.callSid, old));
}

beforeEach(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  delete process.env.VERCEL_ENV;
  n++;
  h.session.callSid = sid();
  h.session.data = {};
  h.session.orderId = null;
});

describe("welcome back keeps a Mutze Shabbos Saturday the phone booked", () => {
  it("Chanukah Saturday Dec 5, 2026 (pickup Sunday): offered and held again", async () => {
    h.session.fromNumber = "+18455550481";
    const [c] = await db.insert(schema.categories).values({ name: "Bounce MZ", sortOrder: 1, active: true }).returning();
    const [castle] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle MZ", priceCents: 10000, quantity: 2, active: true }).returning();
    await lastCall(h.session.fromNumber, [{ productId: castle.id, qty: 1 }], "2026-12-05", "2026-12-06");
    await call("resume-choice", { Digits: "1" });
    const lines = (h.session.data.resumeLines ?? []) as { p: number; state: string }[];
    expect(lines.map((l) => l.p)).toEqual([castle.id]);
    expect(lines[0].state).toBe("free");
  });
  it("a regular-week Saturday (Jan 9, 2027, the Admin switch Off) is still left out", async () => {
    h.session.fromNumber = "+18455550482";
    const [c] = await db.insert(schema.categories).values({ name: "Bounce MZ2", sortOrder: 1, active: true }).returning();
    const [castle] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle MZ2", priceCents: 10000, quantity: 2, active: true }).returning();
    await lastCall(h.session.fromNumber, [{ productId: castle.id, qty: 1 }], "2027-01-09", "2027-01-10");
    await call("resume-choice", { Digits: "1" });
    const lines = (h.session.data.resumeLines ?? []) as { p: number }[];
    expect(lines.map((l) => l.p)).toEqual([]);
  });
});
