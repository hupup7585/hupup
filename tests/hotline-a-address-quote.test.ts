import { afterEach, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A (Dec 1, 2026), item 4: the address check could take about 27 seconds (Twilio waits 15) and ran
   up to 3 times per checkout because the result was never kept. Now one overall limit (8 s; past it the same fallback
   as when every map service fails) and the quote is kept on the call. Simulated calls. */
const h = vi.hoisted(() => ({
  calls: 0,
  slow: false,
  session: { callSid: "CAquote", fromNumber: "+18455550191", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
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
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async () => {
    h.calls++;
    if (h.slow) return new Promise(() => undefined); // the map services never answer
    return { ok: true, zone: "Monroe", feeCents: 1500, kind: "area" };
  },
}));

import { db, schema } from "@/lib/db";
import { handleVoice, QUOTE_DEADLINE_MS } from "@/lib/ivr/flow";

const call = (action: string) => handleVoice({ action, query: new URLSearchParams(), body: { CallSid: "CAquote" }, callSid: "CAquote", from: "+18455550191" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]).join(" ");

async function cart(address: string) {
  const [c] = await db.insert(schema.categories).values({ name: `Cat ${Math.random()}`, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 3, active: true }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: "2027-03-17", pickupDate: "2027-03-18", holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  h.session.data = { dayOrderIds: [o.id], address, town: "Monroe" };
}

afterEach(() => {
  vi.useRealTimers();
  h.slow = false;
  h.calls = 0;
});

describe("Hotline A item 4: the delivery quote on a call", () => {
  it("looked up once per call for the same address and day: the second price step reuses it", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    await cart("1 Forest Rd, Monroe, NY 10950");
    const first = said(await call("addr-price"));
    const second = said(await call("addr-price"));
    expect(first).toContain("15 dollars");
    expect(second).toBe(first);
    expect(h.calls).toBe(1);
  });
  it("a different address is looked up again", async () => {
    await cart("1 Forest Rd, Monroe, NY 10950");
    await call("addr-price");
    h.session.data = { ...h.session.data, address: "5 Lake St, Monroe, NY 10950" };
    await call("addr-price");
    expect(h.calls).toBe(2);
  });
  it("map services that never answer: the step answers within the limit (the town's fallback price), never past Twilio's 15 s", async () => {
    expect(QUOTE_DEADLINE_MS).toBeLessThanOrEqual(10_000);
    await cart("1 Forest Rd, Monroe, NY 10950");
    h.slow = true;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let done = false;
    const p = call("addr-price").then((x) => ((done = true), x));
    await vi.advanceTimersByTimeAsync(QUOTE_DEADLINE_MS - 100);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    const xml = await p;
    expect(done).toBe(true);
    expect(xml).toContain("<Response>");
    expect(h.session.data.quote).toBeTruthy(); // kept: the next step never waits again
  });
});
