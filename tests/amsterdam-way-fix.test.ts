import { beforeAll, describe, expect, it, vi } from "vitest";
vi.setConfig({ testTimeout: 30_000 });

/* Amsterdam fix (Abraham, Dec 2, 2026, 6:39 PM ET): "6 Amsterdam" on New Booking said "We don't deliver to this
 * address": the map matched the city of Amsterdam, NY (Montgomery County), so the house looked outside Orange County.
 * Now a town-only answer never decides the price, and a street on the Kiryas Joel street list placed outside the
 * delivery counties is priced by the street list (Kiryas Joel, not confirmed, re-checked). A real outside address
 * still says outside. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/r2", () => ({ r2Ready: () => false, r2Put: async () => undefined, r2Delete: async () => undefined, r2Get: async () => new Response(null, { status: 404 }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addressMarks, runAddressChecks } from "@/lib/address-checks";
import { ensurePriced } from "@/lib/order-pricing";
import { deliveryQuote, lookupAddress, onLocalStreet, parseKml } from "@/lib/delivery-areas";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";

const square = (x: number, y: number, d: number) => `${x},${y},0 ${x + d},${y},0 ${x + d},${y + d},0 ${x},${y + d},0 ${x},${y},0`;
const pm = (name: string, coords: string) => `<Placemark><name>${name}</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${coords}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
const KML = `<kml><Document><Folder>${pm("Local Town", square(-74.2, 41.3, 0.1))}${pm("Local", square(-74.17, 41.33, 0.02))}</Folder></Document></kml>`;
const S = { ...SETTING_DEFAULTS, deliveryAreas: JSON.stringify(parseKml(KML)) };
const AMSTERDAM_CITY = { lat: "42.9387", lon: "-74.1882", address: { county: "Montgomery County", state: "New York" } };

/**
 * Stand-in map services as they really answered: the Census has no 6 Amsterdam Way; OpenStreetMap knows Amsterdam Way
 * only without house numbers, and a bare "Amsterdam" is the city of Amsterdam, NY. 1 Main Street, Amsterdam is a real
 * house there.
 */
const maps = (async (url: string) => {
  const u = decodeURIComponent(String(url));
  const census = u.includes("census.gov");
  if (/1 Main Street, Amsterdam/i.test(u))
    return new Response(JSON.stringify(census ? { result: { addressMatches: [{ coordinates: { x: -74.19, y: 42.94 }, geographies: { Counties: [{ GEOID: "36057" }] } }] } } : []));
  if (census) return new Response(JSON.stringify({ result: { addressMatches: [] } }));
  if (/Amsterdam Way/i.test(u) || /Austra/i.test(u)) return new Response(JSON.stringify([]));
  if (/Amsterdam/i.test(u)) return new Response(JSON.stringify([{ ...AMSTERDAM_CITY, class: "boundary", type: "administrative", addresstype: "city" }]));
  return new Response(JSON.stringify([]));
}) as unknown as typeof fetch;

beforeAll(async () => {
  await saveSetting("deliveryAreas", S.deliveryAreas as never, null);
});

describe("Amsterdam fix: Kiryas Joel streets are never 'outside' because of a town with the same name", () => {
  it("the street list has Amsterdam Way and Austra Parkway, and the name without its kind matches", () => {
    expect(onLocalStreet("6 Amsterdam Way", S.localStreets)).toBe(true);
    expect(onLocalStreet("6 Amsterdam", S.localStreets)).toBe(true);
    expect(onLocalStreet("20 Austra Parkway unit 103", S.localStreets)).toBe(true);
    expect(onLocalStreet("1 Main Street", S.localStreets)).toBe(false);
  });

  it.each([
    "6 Amsterdam",
    "6 Amsterdam Way",
    "6 Amsterdam Way, unit 301, Monroe, NY 10950",
    "6 Amsterdam Way Kiryas Joel 10926",
    "20 Austra Parkway unit 103 Monroe NY 10950",
  ])("%s prices in the Kiryas Joel zone ($10), not confirmed", async (address) => {
    const q = await deliveryQuote(address, S, maps, "2026-12-03");
    expect(q).toMatchObject({ ok: true, zone: "Kiryas Joel", kind: "local", feeCents: 1000, unconfirmed: true });
  });

  it("a real outside address still says outside", async () => {
    expect(await deliveryQuote("1 Main Street, Amsterdam, NY 12010", S, maps, "2026-12-03")).toEqual({ ok: false, reason: "outside" });
  });

  it("a town-only answer is marked rough and never saved for the address", async () => {
    const r = await lookupAddress("6 Amsterdam", maps, {});
    expect(r.found?.rough).toBe(true);
    await deliveryQuote("6 Amsterdam", S, maps, "2026-12-03");
    const rows = await db.select().from(schema.geocodeCache);
    expect(rows.some((x) => /amsterdam/.test(x.address) && !/main street/.test(x.address))).toBe(false);
  });

  it("an old saved spot for '6 Amsterdam' in the city of Amsterdam (saved before the fix) still prices Kiryas Joel", async () => {
    await db.insert(schema.geocodeCache).values({ address: "7 amsterdam", lat: 42.9387, lng: -74.1882, source: "openstreetmap" });
    const countyFetch = (async (url: string) => {
      const u = String(url);
      if (u.includes("census.gov") && u.includes("coordinates")) return new Response(JSON.stringify({ result: { geographies: { Counties: [{ GEOID: "36057" }] } } }));
      return maps(url as never);
    }) as unknown as typeof fetch;
    const q = await deliveryQuote("7 Amsterdam", S, countyFetch, "2026-12-03");
    expect(q).toMatchObject({ ok: true, kind: "local", feeCents: 1000, unconfirmed: true });
  });

  it("a town-only answer never says outside for a street that is not on the list either (not found instead)", async () => {
    const q = await deliveryQuote("5 Amsterdamm Hill", S, maps, "2026-12-03");
    expect(q.ok === false && q.reason).not.toBe("outside");
  });

  it("a booked order at 6 Amsterdam Way: $10, 'Address not confirmed yet', and the re-check never confirms it from the street list", async () => {
    vi.stubGlobal("fetch", maps);
    const [c] = await db.insert(schema.categories).values({ name: "Bounce houses AMS" }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Bounce House AMS", priceCents: 15000, quantity: 3 }).returning();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-01-12", pickupDate: "2027-01-13", deliveryAddress: "6 Amsterdam Way, unit 301, Monroe, NY 10950", subtotalCents: 15000 }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 15000 });
    expect(await ensurePriced(o.id)).toBe(true);
    const after = (await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0];
    expect([after.deliveryFeeCents, after.deliveryZone]).toEqual([1000, "Kiryas Joel"]);
    expect((await addressMarks([o.id])).get(o.id)).toBe("Address not confirmed yet");
    // the map later answers with only the city of Amsterdam, NY: still not confirmed, no "outside" alert
    const sent: string[] = [];
    await db.update(schema.addressChecks).set({ nextAt: new Date("2026-12-02T14:59:59Z") }).where(eq(schema.addressChecks.orderId, o.id));
    const cityOnly = (async () => new Response(JSON.stringify([{ ...AMSTERDAM_CITY, class: "boundary", type: "administrative", addresstype: "city" }]))) as unknown as typeof fetch;
    await runAddressChecks({ fetcher: cityOnly, send: async (_t, b) => (sent.push(b), { sent: true }), now: new Date("2026-12-02T15:00:00Z") });
    const [chk] = await db.select().from(schema.addressChecks).where(eq(schema.addressChecks.orderId, o.id));
    expect(chk.status).not.toBe("confirmed");
    expect(chk.problem ?? "").not.toMatch(/outside/i);
    expect(sent.some((b) => /outside/i.test(b))).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe("Amsterdam fix: only whole places are rough", () => {
  it("an isolated dwelling (one or two houses) or a house point places the house", async () => {
    const f = (kind: Record<string, string>) => (async (url: string) => new Response(JSON.stringify(String(url).includes("census.gov") ? { result: { addressMatches: [] } } : [{ lat: "41.34", lon: "-74.16", address: { county: "Orange County", state: "New York" }, ...kind }]))) as unknown as typeof fetch;
    expect((await lookupAddress("9 Farm Lane", f({ class: "place", type: "isolated_dwelling", addresstype: "isolated_dwelling" }), {})).found?.rough).toBeUndefined();
    expect((await lookupAddress("9 Farm Lane", f({ class: "place", type: "house", addresstype: "place" }), {})).found?.rough).toBeUndefined();
    expect((await lookupAddress("9 Farm Lane", f({ class: "place", type: "town", addresstype: "town" }), {})).found?.rough).toBe(true);
  });
});
