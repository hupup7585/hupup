import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A (Dec 2026), address and name items 48-52: whole simulated calls. In-memory database; the map
   lookup is a stand-in. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAhotA", fromNumber: "+18455550199", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  quote: { ok: true, zone: "Local", feeCents: 1000, kind: "local" } as Record<string, unknown>,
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
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => h.quote }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { closestStreet } from "@/lib/street-search";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAhotA", ...body }, callSid: "CAhotA", from: "+18455550199" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const { db, schema } = await import("@/lib/db");
  const { reserveItem } = await import("@/lib/orders");
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Soft Hop", priceCents: 6500, quantity: 3, active: true }).returning();
  const r = await reserveItem({ orderId: null, productId: p.id, qty: 1, eventDate: "2026-12-07", channel: "PHONE", status: "HOLD" });
  if (r.ok) h.session.orderId = r.orderId;
  // Chester (10918): the zip's street list from the directory, with no Main Street on it
  const row = (street: string) => ({ lastName: "Test", house: "1", street, town: "Chester", zip: "10918" });
  await db.insert(schema.directoryEntries).values([row("KING ST"), row("FOREST RD"), row("GARFIELD RD")]);
});
beforeEach(() => {
  h.session.data = { name: "Sara Klein", house: "12", zip: "10918" };
  h.quote = { ok: true, zone: "Local", feeCents: 1000, kind: "local" };
  delete process.env.VERCEL_ENV;
});

describe("item 48: the voice street search never forces a different street", () => {
  it("'Main Street' in Chester (not on the list) is read back as Main Street, never King Street", async () => {
    expect(closestStreet("main street", ["King Street", "Forest Road", "Garfield Road"])).toBeNull();
    expect(redirect(await call("heard", { SpeechResult: "main street" }, "f=street"))).toBe("addr-street-rb?m=v");
    expect(String(h.session.data.heard)).toMatch(/^main street$/i);
    expect(said(await call("addr-street-rb", {}, "m=v")).join(" ")).not.toContain("King");
  });
  it("a close street is still found ('king street', 'garfeld rode')", async () => {
    await call("heard", { SpeechResult: "king street" }, "f=street");
    expect(h.session.data.heard).toBe("King Street");
    expect(closestStreet("garfeld rode", ["King Street", "Forest Road", "Garfield Road"])).toBe("Garfield Road");
  });
});
