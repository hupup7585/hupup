import { beforeEach, describe, expect, it, vi } from "vitest";

/* Extra check HU2, HU4, HU5 (Nov 28, 2026): welcome back. Simulated calls on an in-memory database. */
const h = vi.hoisted(() => ({ session: { callSid: "CAwb", fromNumber: "+18455550466", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" } }));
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
const sid = () => `CAwb${n}`;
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

describe("HU2: the extra laser gun pack comes back with its maze", () => {
  it("both are free again; neither is reported taken", async () => {
    h.session.fromNumber = "+18455550461";
    const [lt] = await db.insert(schema.categories).values({ name: "Laser Tag", sortOrder: 2, active: true }).returning();
    const [add] = await db.insert(schema.categories).values({ name: "Laser tag add-ons", sortOrder: 9, active: true }).returning();
    const [maze] = await db.insert(schema.products).values({ categoryId: lt.id, name: "Maze with 6 laser guns", priceCents: 40000, quantity: 1, active: true }).returning();
    const [pack] = await db.insert(schema.products).values({ categoryId: add.id, name: "6 extra laser guns", priceCents: 10000, quantity: 3, active: true }).returning();
    await lastCall(h.session.fromNumber, [{ productId: maze.id, qty: 1 }, { productId: pack.id, qty: 1 }], "2026-12-23", "2026-12-24");
    await call("resume-choice", { Digits: "1" });
    const lines = h.session.data.resumeLines as { p: number; state: string; holdId: number | null }[];
    expect(lines.find((l) => l.p === pack.id)?.state).toBe("free");
    expect(lines.find((l) => l.p === maze.id)?.state).toBe("free");
    expect(lines.find((l) => l.p === pack.id)?.holdId).toBe(lines.find((l) => l.p === maze.id)?.holdId); // one booking
  });
});

describe("HU5: an item switched off since the last call is not offered", () => {
  it("left out of welcome back", async () => {
    h.session.fromNumber = "+18455550465";
    const [c] = await db.insert(schema.categories).values({ name: "Bounce HU5", sortOrder: 1, active: true }).returning();
    const [gone] = await db.insert(schema.products).values({ categoryId: c.id, name: "Old item", priceCents: 10000, quantity: 2, active: false }).returning();
    const [kept] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle HU5", priceCents: 10000, quantity: 2, active: true }).returning();
    await lastCall(h.session.fromNumber, [{ productId: gone.id, qty: 1 }, { productId: kept.id, qty: 1 }], "2026-12-28", "2026-12-29");
    await call("resume-choice", { Digits: "1" });
    const lines = h.session.data.resumeLines as { p: number }[];
    expect(lines.map((l) => l.p)).toEqual([kept.id]);
  });
});

describe("HU4: a Chol Hamoed Friday kept for Mutze Shabbes stays one booking (decision 38: never in Chanukah)", () => {
  it("the Friday is kept for Mutze Shabbes on this call (later items go on the same booking)", async () => {
    h.session.fromNumber = "+18455550464";
    const [c] = await db.insert(schema.categories).values({ name: "Bounce HU4", sortOrder: 1, active: true }).returning();
    const [castle] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle HU4", priceCents: 20000, quantity: 2, active: true }).returning();
    await lastCall(h.session.fromNumber, [{ productId: castle.id, qty: 1 }], "2028-04-14", "2028-04-16"); // Chol Hamoed Friday, picked up Sunday
    await call("resume-choice", { Digits: "1" });
    expect((h.session.data.mutzeDays as string[] | undefined) ?? []).toContain("2028-04-14");
  });
});

describe("phone bugs 8-9 (Dec 1, 2026): welcome back edge cases", () => {
  it("HU2: an extra gun pack whose maze is no longer free is counted as taken (never held alone)", async () => {
    h.session.fromNumber = "+18455550467";
    const cat = async (name: string, sortOrder: number) =>
      (await db.select().from(schema.categories).where(eq(schema.categories.name, name)))[0] ?? (await db.insert(schema.categories).values({ name, sortOrder, active: true }).returning())[0];
    const lt = await cat("Laser Tag", 2);
    const add = await cat("Laser tag add-ons", 9);
    const [maze] = await db.insert(schema.products).values({ categoryId: lt.id, name: "Maze with 6 laser guns HU2b", priceCents: 40000, quantity: 1, active: true }).returning();
    const [pack] = await db.insert(schema.products).values({ categoryId: add.id, name: "6 extra laser guns HU2b", priceCents: 10000, quantity: 3, active: true }).returning();
    // someone else booked the only maze that day
    const [x] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2026-12-22", pickupDate: "2026-12-23", subtotalCents: 40000 }).returning();
    await db.insert(schema.orderItems).values({ orderId: x.id, productId: maze.id, qty: 1, unitPriceCents: 40000 });
    await lastCall(h.session.fromNumber, [{ productId: maze.id, qty: 1 }, { productId: pack.id, qty: 1 }], "2026-12-22", "2026-12-23");
    await call("resume-choice", { Digits: "1" });
    const lines = h.session.data.resumeLines as { p: number; state: string; holdId: number | null }[];
    expect(lines.find((l) => l.p === maze.id)?.state).toBe("taken");
    expect(lines.find((l) => l.p === pack.id)).toMatchObject({ state: "taken", holdId: null });
  });
  it("HU4: a Chanukah Friday picked up Sunday is NOT kept for Mutze Shabbes (decision 38)", async () => {
    h.session.fromNumber = "+18455550468";
    const [c] = await db.insert(schema.categories).values({ name: "Bounce HU4b", sortOrder: 1, active: true }).returning();
    const [castle] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle HU4b", priceCents: 20000, quantity: 2, active: true }).returning();
    await lastCall(h.session.fromNumber, [{ productId: castle.id, qty: 1 }], "2026-12-11", "2026-12-13"); // Chanukah Friday
    await call("resume-choice", { Digits: "1" });
    expect((h.session.data.mutzeDays as string[] | undefined) ?? []).not.toContain("2026-12-11");
  });
});
