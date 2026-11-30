/* Deep check Nov 30 06:00 A12: with one ocean ball set turned off in Admin, keys 1-3 followed the list, so "200 balls for
   15 dollars, press 1" was said and key 1 added the 500 set. Keys now stay 200 / 500 / 700; an off set is left out. */
import { beforeAll, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({
  session: { callSid: "CAx", fromNumber: "+18455550302", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
}));
vi.mock("@/lib/db", async () => { const { createMemoryDb } = await import("./helpers/memory-db"); const m = await createMemoryDb(); return { db: m.db, schema: m.schema }; });
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session, getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true, lateHoursToday: () => null }));
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { redirect, said, gatherAction } from "./helpers/phone-check-common";
const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAx", ...body }, callSid: "CAx", from: "+18455550302" });
const resetSession = () => Object.assign(h.session, { orderId: null, data: {}, outcome: "browsing", startedAt: new Date() });

let bal = 0;
const ids: Record<number, number> = {};
const D = "2026-12-08";
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.VERCEL_ENV = "production";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  bal = (await db.insert(schema.products).values({ categoryId: c.id, name: "Soft Hop", priceCents: 16500, quantity: 2, active: true }).returning())[0].id;
  // the memory database seeds the three sets (200 / 500 / 700, $10 / $15 / $20): the 200 set is turned off
  for (const balls of [200, 500, 700]) {
    const [p] = await db.select().from(schema.products).where(eq(schema.products.name, `${balls} ocean balls`));
    ids[balls] = p.id;
  }
  await db.update(schema.products).set({ active: false }).where(eq(schema.products.id, ids[200]));
});
describe("A12: ocean balls with the 200 set turned off", () => {
  it("the menu says 500 and 700 with their own prices and keys 2 and 3; key 2 adds the 500 set, key 1 adds nothing", async () => {
    resetSession();
    await call("add", {}, `p=${bal}&d=${D}&q=1`);
    const menu = said(await call("ocean", {}, `d=${D}`)).join(" ");
    expect(menu).not.toMatch(/200 balls/);
    expect(menu).toMatch(/500 balls for 15 dollars, press 2/);
    expect(menu).toMatch(/700 balls for 20 dollars, press 3/);
    await call("ocean-choice", { Digits: "1" }, `d=${D}`);
    await call("ocean-choice", { Digits: "2" }, `d=${D}`);
    const items = await db.select().from(schema.orderItems).where(inArray(schema.orderItems.productId, [ids[200], ids[500], ids[700]]));
    expect(items.map((i) => i.productId)).toEqual([ids[500]]);
  });
});
