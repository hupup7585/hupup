import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 5:58 PM D16: a cart saved at the Shabbos cut-off was missed by welcome back when a later call from
   the same number left its own cart: the saved items stayed held until their saved time and were never offered. Now
   both carts are offered together. Whole welcome-back steps on the in-memory database. */
const h = vi.hoisted(() => ({ session: { callSid: "CAd16", fromNumber: "+18455550716", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" } }));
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
const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CAd16", ...body }, callSid: "CAd16", from: "+18455550716" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");

let castle = 0;
let boat = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  delete process.env.VERCEL_ENV;
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 15000, quantity: 2, active: true }).returning())[0].id;
  boat = (await db.insert(schema.products).values({ categoryId: c.id, name: "Slide", priceCents: 9000, quantity: 2, active: true }).returning())[0].id;
  // 1) a call cut off before Shabbos: its Castle is saved (held) until after Shabbos
  await db.insert(schema.callSessions).values({ callSid: "CAsaved", fromNumber: "+18455550716", startedAt: new Date(Date.now() - 3 * 3600_000) });
  const [a] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: "2027-02-15", pickupDate: "2027-02-16", holdExpiresAt: new Date(Date.now() + 3600_000), callSid: "CAsaved" }).returning();
  await db.insert(schema.orderItems).values({ orderId: a.id, productId: castle, qty: 1, unitPriceCents: 15000 });
  await db.update(schema.callSessions).set({ data: { cartLeft: [a.id], shabbesSaved: new Date(Date.now() + 3600_000).toISOString() } }).where(eq(schema.callSessions.callSid, "CAsaved"));
  // 2) a later call from the same number left its own cart (released)
  await db.insert(schema.callSessions).values({ callSid: "CAlater", fromNumber: "+18455550716", startedAt: new Date(Date.now() - 3600_000) });
  const [b] = await db.insert(schema.orders).values({ status: "CANCELLED", channel: "PHONE", eventDate: "2027-02-15", pickupDate: "2027-02-16", callSid: "CAlater" }).returning();
  await db.insert(schema.orderItems).values({ orderId: b.id, productId: boat, qty: 1, unitPriceCents: 9000 });
  await db.update(schema.callSessions).set({ data: { cartLeft: [b.id] } }).where(eq(schema.callSessions.callSid, "CAlater"));
});

describe("D16: welcome back offers the cart saved at the cut-off too", () => {
  it("both carts' items come back (the saved Castle and the later call's Slide)", async () => {
    expect(redirect(await call("resume-choice", { Digits: "1" }))).toBe("resume-items");
    const lines = h.session.data.resumeLines as { p: number }[];
    expect(lines.map((l) => l.p).sort()).toEqual([castle, boat].sort());
  });
});
