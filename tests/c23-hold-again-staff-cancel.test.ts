import { beforeAll, describe, expect, it, vi } from "vitest";

/* 15:00 deep check C23 (Nov 30, 2026): Box 30's hold check could hold again an order that staff had cancelled. The note
   "Expired hold released" stays on an order for good, so an order whose hold ran out once, was held again by the
   caller and was then cancelled by staff still looked "simply ran out". Now only an order whose LAST status change
   was the timeout release is offered and held again. Whole simulated call on the in-memory database (the status
   history comes from the database trigger, as live). */
const h = vi.hoisted(() => ({
  session: { callSid: "CAc23", fromNumber: "+18455550123", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { releaseExpired } from "@/lib/orders";
import { explainStatus } from "@/lib/status-history";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAc23", ...body }, callSid: "CAc23", from: "+18455550123" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]);
const orderOf = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const CHECK = "It sounds like we got disconnected. To keep the items in your cart, press any key to continue.";
let orderId = 0;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const { reserveItem } = await import("@/lib/orders");
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Soft Hop", priceCents: 6500, quantity: 3, active: true }).returning();
  const r = await reserveItem({ orderId: null, productId: p.id, qty: 1, eventDate: "2026-12-07", channel: "PHONE", status: "HOLD" });
  if (!r.ok) throw new Error("no hold");
  orderId = r.orderId;
  h.session.orderId = orderId;
});

describe("C23: the hold check never brings back an order staff cancelled", () => {
  it("the hold simply ran out (timeout release): the check plays and any key holds the items again (unchanged)", async () => {
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, orderId));
    expect(await releaseExpired()).toBeGreaterThan(0);
    expect((await orderOf(orderId)).notes).toContain("Expired hold released");
    const x = await call("ask", {}, "f=name");
    expect(said(x)).toEqual([CHECK]);
    const action = x.match(/action="([^"]+)"/)![1].replace(/&amp;/g, "&");
    await call("cart-hold-key", { Digits: "1" }, new URL(action).searchParams.toString());
    expect((await orderOf(orderId)).status).toBe("HOLD");
  });

  it("held again, then cancelled by staff: no hold check, and a late key press does not hold it again", async () => {
    await db.update(schema.orders).set({ status: "CANCELLED", holdExpiresAt: null }).where(eq(schema.orders.id, orderId));
    await explainStatus(orderId, "CANCELLED", "Customer asked to cancel", 7); // as Admin's status change records it
    const o = await orderOf(orderId);
    expect(o.status).toBe("CANCELLED");
    expect(o.notes).toContain("Expired hold released"); // the old note is still there
    const x = await call("ask", {}, "f=name");
    expect(said(x)).not.toContain(CHECK);
    await call("cart-hold-key", { Digits: "1" }, new URLSearchParams({ to: "ask", q: "f=name" }).toString());
    expect((await orderOf(orderId)).status).toBe("CANCELLED");
  });

  it("a system cancel with another reason (not the timeout) is not held again either", async () => {
    const [p] = await db.select().from(schema.products).limit(1);
    const { reserveItem } = await import("@/lib/orders");
    const r = await reserveItem({ orderId: null, productId: p.id, qty: 1, eventDate: "2026-12-08", channel: "PHONE", status: "HOLD" });
    if (!r.ok) throw new Error("no hold");
    h.session.orderId = r.orderId;
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, r.orderId));
    await releaseExpired();
    await call("cart-hold-key", { Digits: "1" }, new URLSearchParams({ to: "ask", q: "f=name" }).toString());
    expect((await orderOf(r.orderId)).status).toBe("HOLD"); // the timeout release: held again
    await db.update(schema.orders).set({ status: "CANCELLED", holdExpiresAt: null }).where(eq(schema.orders.id, r.orderId));
    await explainStatus(r.orderId, "CANCELLED", "All items were taken by other bookings");
    await call("cart-hold-key", { Digits: "1" }, new URLSearchParams({ to: "ask", q: "f=name" }).toString());
    expect((await orderOf(r.orderId)).status).toBe("CANCELLED");
  });
});
