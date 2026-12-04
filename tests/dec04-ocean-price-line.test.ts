import { beforeAll, describe, expect, it, vi } from "vitest";

/* Dec 4, 2026 open question (Admin "oceanPriceChangeLine", off; simulated call): a jumping balloon is removed from the
   cart and the ocean balls left switch to their price when booked alone. Off, or its words still waiting: only the cart
   total says it, as today. On and approved: the draft line says the new price right after the removed line. */
const h = vi.hoisted(() => ({
  ov: {} as Record<string, unknown>,
  session: { callSid: "CAd04o", fromNumber: "+18455550404", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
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
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.ov }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { reserveItem } from "@/lib/orders";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { saveSetting } from "@/lib/settings";

const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAd04o", ...body }, callSid: "CAd04o", from: "+18455550404" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const ids: Record<string, number> = {};
let day = 0;
async function cart() {
  const d = `2027-04-${String(++day).padStart(2, "0")}`;
  const a = await reserveItem({ orderId: null, productId: ids.balloon, qty: 1, eventDate: d, channel: "PHONE", status: "HOLD" });
  if (!a.ok) throw new Error("balloon not booked");
  const b = await reserveItem({ orderId: a.orderId, productId: ids.o500, qty: 1, eventDate: d, channel: "PHONE", status: "HOLD" });
  if (!b.ok) throw new Error("balls not booked");
  h.session.data = { dayOrderIds: [a.orderId] };
  h.session.orderId = a.orderId;
  const lines = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, a.orderId));
  expect(lines.find((x) => x.productId === ids.o500)!.unitPriceCents).toBe(1500); // with the balloon: the add-on price
  return a.orderId;
}
/** the cart's remove list: the key for the balloon */
async function removeBalloon() {
  const list = said(await call("remove"));
  const m = list.match(/(?:press (\d)[^.]*Soft Hop|Soft Hop[^.]*press (\d))/i);
  return call("remove-choice", { Digits: m?.[1] ?? m?.[2] ?? "1" });
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [b] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  ids.balloon = (await db.insert(schema.products).values({ categoryId: b.id, name: "Soft Hop", priceCents: 10000, quantity: 5, active: true }).returning())[0].id;
  for (const p of await db.select().from(schema.products)) if (p.name === "500 ocean balls") ids.o500 = p.id;
  expect(ids.o500).toBeTruthy();
});

describe("Dec 4: the new ocean balls price when the balloon is removed", () => {
  it("off (default): the removed line, never the price line", async () => {
    await cart();
    const x = said(await removeBalloon());
    expect(x).toMatch(/removed/i);
    expect(x).not.toContain("the price when booked without a bounce house");
  });
  it("on, words still waiting: as today", async () => {
    await saveSetting("oceanPriceChangeLine" as never, true as never);
    await cart();
    expect(said(await removeBalloon())).not.toContain("the price when booked without a bounce house");
  });
  it("on and approved: the new price right after the removed line", async () => {
    h.ov = { ocean_price_changed: { text: PROMPTS.ocean_price_changed.text, approvedAt: new Date() } };
    await cart();
    const x = said(await removeBalloon());
    expect(x).toContain("500 ocean balls are now 30 dollars, the price when booked without a bounce house.");
    await saveSetting("oceanPriceChangeLine" as never, false as never);
    h.ov = {};
  });
});
