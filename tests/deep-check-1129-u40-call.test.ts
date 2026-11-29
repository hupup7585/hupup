import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026 05:58 U40, whole simulated call: the cart's hold ends while the caller is on the line, another
   customer books the last unit, then the caller presses a key: the cart is not renewed (the item is not held for two
   people). The same with the unit still free: renewed, as box 30 says. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAu40", fromNumber: "+18455550640", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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
import { reserveItem } from "@/lib/orders";

const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAu40", ...body }, callSid: "CAu40", from: "+18455550640" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const status = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].status;

// A Monday (no Shabbes or Yom Tov involved): 3:45 PM is past the 3:30 PM cut-off, 10:00 AM is before it

const day = "2027-10-12";
async function cartWithOne(tag: string) {
  const [c] = await db.insert(schema.categories).values({ name: `Bounce ${tag}`, sortOrder: 9, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${tag}`, priceCents: 12000, quantity: 1, active: true }).returning();
  const r = await reserveItem({ orderId: null, productId: p.id, qty: 1, eventDate: day, channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 10 * 60_000), callSid: "CAu40" });
  if (!r.ok) throw new Error("no hold");
  h.session.orderId = r.orderId;
  h.session.data = { dayOrderIds: [r.orderId] };
  // the hold ends while the caller listens (it no longer counts)
  await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, r.orderId));
  return { id: r.orderId, pid: p.id };
}
const end = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].holdExpiresAt!.getTime();

describe("U40: a key press after the cart's hold ended", () => {
  it("someone else booked the last unit meanwhile: the caller's key press does not renew the cart", async () => {
    const { id, pid } = await cartWithOne("u40call-a");
    const [other] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: day, pickupDate: addDays(day, 1) }).returning();
    await db.insert(schema.orderItems).values({ orderId: other.id, productId: pid, qty: 1, unitPriceCents: 12000 });
    await call("book-choice", { Digits: "*" });
    expect(await end(id)).toBeLessThan(Date.now());
  });
  it("the unit is still free: the key press renews the cart (box 30)", async () => {
    const { id } = await cartWithOne("u40call-b");
    await call("book-choice", { Digits: "*" });
    expect(await end(id)).toBeGreaterThan(Date.now());
  });
});
