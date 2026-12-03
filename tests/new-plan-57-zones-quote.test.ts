import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Audit (Dec 3, 2026), new plan item 57: the Owner's zone list (off, order, Kiryas Joel prices) really changes the
   delivery price, on the website quote and in a simulated phone call. In-memory database; the map lookup is a
   stand-in (the free Census service answers with a spot, inside Orange County, NY). */
const h = vi.hoisted(() => ({
  session: { callSid: "CAzone", fromNumber: "+18455550177", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { clearSettingsCache, getSettings, saveSetting } from "@/lib/settings";
import { deliveryQuote, type DeliveryArea } from "@/lib/delivery-areas";
import { handleVoice } from "@/lib/ivr/flow";

const sq = (x: number, y: number, s = 1): [number, number][] => [[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]];
const AREAS: DeliveryArea[] = [
  { id: "Local#0", mapName: "Local", name: "Kiryas Joel", priceCents: null, polygons: [sq(0, 0)] },
  { id: "Monroe#0", mapName: "Monroe", name: "Monroe", priceCents: null, polygons: [sq(5, 5)] },
  { id: "Chester#0", mapName: "Chester", name: "Chester", priceCents: null, polygons: [sq(5.2, 5.2)] },
];
// every address is at (5.5, 5.5): inside both Monroe and Chester, in Orange County, NY
const census = vi.fn(async (url: string) => {
  const j = /onelineaddress/.test(url)
    ? { result: { addressMatches: [{ coordinates: { x: 5.5, y: 5.5 }, geographies: { Counties: [{ GEOID: "36071" }] } }] } }
    : { result: { geographies: { Counties: [{ GEOID: "36071" }] } } };
  return new Response(JSON.stringify(j), { status: 200, headers: { "content-type": "application/json" } });
});
let n = 0;
const quote = async () => deliveryQuote(`${++n} Test Street, Monroe, NY 10950`, (await getSettings()) as never, census as unknown as typeof fetch, "2026-12-14");
const zoneList = async (v: unknown) => {
  await saveSetting("deliveryZoneList", v ? JSON.stringify(v) : "");
  clearSettingsCache();
};

beforeAll(async () => {
  delete process.env.GOOGLE_MAPS_API_KEY;
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await saveSetting("deliveryAreas", JSON.stringify(AREAS));
  await saveSetting("geoBackupOsmOn", "false");
});
beforeEach(async () => {
  await zoneList(null);
});

describe("the website quote follows the Owner's zone list", () => {
  it("nothing set: the first zone on the map wins (today)", async () => {
    expect(await quote()).toMatchObject({ ok: true, zone: "Monroe", kind: "area" });
  });
  it("reorder: Chester moved above Monroe wins", async () => {
    await zoneList({ zones: {}, order: ["Chester#0", "Monroe#0", "Local#0"] });
    expect(await quote()).toMatchObject({ ok: true, zone: "Chester" });
  });
  it("Monroe off: Chester; both off: the Orange County price, never refused", async () => {
    await zoneList({ zones: { "Monroe#0": { off: true } }, order: [] });
    expect(await quote()).toMatchObject({ ok: true, zone: "Chester" });
    await zoneList({ zones: { "Monroe#0": { off: true }, "Chester#0": { off: true } }, order: [] });
    expect(await quote()).toMatchObject({ ok: true, zone: "Anywhere else in Orange County" });
  });
  it("a zone set to the Kiryas Joel prices is priced like Kiryas Joel", async () => {
    const plain = await quote();
    await zoneList({ zones: { "Monroe#0": { group: "kj" } }, order: [] });
    const kj = await quote();
    expect(kj).toMatchObject({ ok: true, zone: "Monroe", kind: "local" });
    expect(plain.ok && kj.ok && kj.feeCents).toBe(plain.ok ? (await import("@/lib/delivery-areas")).priceFor(AREAS[0], (await getSettings()) as never, "2026-12-14") : -1);
  });
});

describe("a simulated phone call uses the same list", () => {
  const call = (action: string, body: Record<string, string> = {}, q = "") =>
    handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAzone", ...body }, callSid: "CAzone", from: "+18455550177" });
  const zoneSaid = () => ((h.session.data.quote as { q?: { zone?: string } } | undefined)?.q?.zone ?? null);
  beforeEach(() => {
    vi.stubGlobal("fetch", census);
    h.session.data = { name: "Sara Klein", house: String(++n), street: "Test Street", town: "Monroe", zip: "10950", address: `${n} Test Street, Monroe, NY 10950` };
  });
  it("Monroe on: the call is priced for Monroe; Monroe off: for Chester", async () => {
    await call("addr-check");
    expect(zoneSaid()).toBe("Monroe");
    await zoneList({ zones: { "Monroe#0": { off: true } }, order: [] });
    h.session.data = { ...h.session.data, quote: undefined, house: String(++n), address: `${n} Test Street, Monroe, NY 10950` };
    await call("addr-check");
    expect(zoneSaid()).toBe("Chester");
  });
});

it("the stand-in map was used (no real network)", async () => {
  const rows = await db.select().from(schema.geocodeCache).where(eq(schema.geocodeCache.source, "census"));
  expect(rows.length).toBeGreaterThan(0);
});
