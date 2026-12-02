import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.setConfig({ testTimeout: 30_000 });

/* Order 1102 (Abraham, Nov 30, 2026, 10:47 PM ET): 20 Austra Parkway, unit 103, Monroe, NY 10950 is in Kiryas Joel ($10
 * delivery) but was charged $15: no map service answered, so the town word "Monroe" gave the nearby-towns price. Now:
 * (1) one more map try without the unit; (2) the Kiryas Joel street list before the town, never "Monroe" alone;
 * (3) "Monroe" / 10950 alone: the Kiryas Joel price and "Delivery price needs checking" for staff; (4) the automatic
 * re-check gives staff the right price when the zone differs. Order 1102 itself is not touched (Abraham decides). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/r2", () => ({ r2Ready: () => false, r2Put: async () => undefined, r2Delete: async () => undefined, r2Get: async () => new Response(null, { status: 404 }) }));
vi.mock("@/lib/voicemail", async (orig) => ({ ...(await orig<typeof import("@/lib/voicemail")>()), mainBox: async () => ({ notifySms: ["+18455550999"], notifyEmail: [] }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { deliveryQuote, fallbackQuote, parseKml, withoutUnit } from "@/lib/delivery-areas";
import { addressMarks, noteAddressCheck, runAddressChecks } from "@/lib/address-checks";
import { ensurePriced } from "@/lib/order-pricing";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";

const square = (x: number, y: number, d: number) => `${x},${y},0 ${x + d},${y},0 ${x + d},${y + d},0 ${x},${y + d},0 ${x},${y},0`;
const pm = (name: string, coords: string) => `<Placemark><name>${name}</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${coords}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
const KML = `<kml><Document><Folder>${pm("Local Town", square(-74.2, 41.3, 0.1))}${pm("Local", square(-74.17, 41.33, 0.02))}</Folder></Document></kml>`;
const S = { ...SETTING_DEFAULTS, deliveryAreas: JSON.stringify(parseKml(KML)) };
const ADDRESS = "20 Austra Parkway, unit 103, Monroe, NY 10950";
const IN_KJ: [number, number] = [-74.16, 41.34];
const IN_NEARBY: [number, number] = [-74.12, 41.36];

/** Stand-in map services: "fail" = no answer (timeout); a function decides per address. */
const maps = (answer: (address: string) => [number, number] | "fail" | "none", calls: string[] = []) =>
  (async (url: string) => {
    const u = decodeURIComponent(String(url));
    calls.push(u);
    const a = answer(u);
    if (a === "fail") throw new Error("timeout");
    if (a === "none") return new Response(JSON.stringify(u.includes("census.gov") ? { result: { addressMatches: [] } } : []));
    if (u.includes("census.gov")) return new Response(JSON.stringify({ result: { addressMatches: [{ coordinates: { x: a[0], y: a[1] }, geographies: { Counties: [{ GEOID: "36071" }] } }] } }));
    return new Response(JSON.stringify([{ lat: String(a[1]), lon: String(a[0]), address: { county: "Orange County", state: "New York" } }]));
  }) as unknown as typeof fetch;
const allFail = maps(() => "fail");

beforeAll(async () => {
  await saveSetting("deliveryAreas", S.deliveryAreas as never, null);
});
afterAll(() => vi.unstubAllGlobals());

describe("order 1102: 20 Austra Parkway, unit 103, Monroe, NY 10950", () => {
  it("no map service answers: the Kiryas Joel street list decides: Kiryas Joel, $10 (not the $15 nearby-towns price)", async () => {
    const q = await deliveryQuote(ADDRESS, S, allFail, "2026-12-02");
    expect(q).toMatchObject({ ok: true, zone: "Kiryas Joel", kind: "local", feeCents: 1000, source: "streets", unconfirmed: true });
    expect((q as { needsCheck?: boolean }).needsCheck).toBeUndefined();
  });

  it("one more map try without the unit: found in Kiryas Joel, and remembered for the address as typed", async () => {
    const f = maps((u) => (/unit 103/i.test(u) ? "none" : IN_KJ)); // the services answer "not found" with the unit
    const q = await deliveryQuote("21 Austra Parkway, unit 103, Monroe, NY 10950", S, f, "2026-12-02");
    expect(q).toMatchObject({ ok: true, kind: "local", feeCents: 1000 });
    expect((q as { source?: string }).source).not.toBe("town");
    const [hit] = await db.select().from(schema.geocodeCache).where(eq(schema.geocodeCache.address, "21 austra parkway, unit 103, monroe, ny 10950"));
    expect(hit?.lat).toBeCloseTo(IN_KJ[1]);
    expect(withoutUnit(ADDRESS)).toBe("20 Austra Parkway, Monroe, NY 10950");
    // deep audit (Dec 1): when the services do not answer at all, no second round (it would run past the phone's 15
    // seconds); the street list prices it and the re-check tries again later
    const calls: string[] = [];
    const q2 = await deliveryQuote("22 Austra Parkway, unit 5, Monroe, NY 10950", S, maps(() => "fail", calls), "2026-12-02");
    expect(q2).toMatchObject({ kind: "local", feeCents: 1000, source: "streets" });
    expect(calls.length).toBe(2); // census and openstreetmap once each
    expect(withoutUnit("5 Forest Rd Apt 3B, Monroe")).toBe("5 Forest Rd, Monroe");
  });

  it("'Monroe' / 10950 alone never gives the higher price: Kiryas Joel's price, marked 'Delivery price needs checking'", () => {
    expect(fallbackQuote("5 Unknown Lane, Monroe, NY 10950", S, "2026-12-02")).toMatchObject({ kind: "local", feeCents: 1000, needsCheck: true });
    expect(fallbackQuote("5 Unknown Lane, Chester, NY 10918", S, "2026-12-02")).toMatchObject({ kind: "area", feeCents: 1500 });
    expect(fallbackQuote("5 Unknown Lane, Kiryas Joel, NY 10950", S, "2026-12-02")).toMatchObject({ kind: "local", feeCents: 1000 });
    // a Kiryas Joel street typed with a different nearby town keeps that town's rule (the list is for Kiryas Joel / Monroe)
    expect(fallbackQuote("20 Austra Parkway, Chester, NY 10918", S, "2026-12-02")).toMatchObject({ kind: "area" });
  });

  it("a booked order (one bounce house) at that address: $10 delivery, and staff see the right marks", async () => {
    vi.stubGlobal("fetch", allFail);
    const [c] = await db.insert(schema.categories).values({ name: "Bounce houses 1102" }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Bounce House 1102", priceCents: 15000, quantity: 3 }).returning();
    const order = async (address: string) => {
      const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-01-12", pickupDate: "2027-01-13", deliveryAddress: address, subtotalCents: 15000 }).returning();
      await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 15000 });
      expect(await ensurePriced(o.id)).toBe(true);
      return (await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0];
    };
    const austra = await order(ADDRESS);
    expect([austra.deliveryFeeCents, austra.deliveryZone]).toEqual([1000, "Kiryas Joel"]);
    expect((await addressMarks([austra.id])).get(austra.id)).toBe("Address not confirmed yet");
    const unknown = await order("7 Unknown Lane, Monroe, NY 10950");
    expect(unknown.deliveryFeeCents).toBe(1000);
    expect((await addressMarks([unknown.id])).get(unknown.id)).toBe("Delivery price needs checking");

    // (4) the automatic re-check later places that house in the nearby towns: staff get the right price; the order is
    // never repriced, charged or refunded by the check
    const sent: string[] = [];
    await db.update(schema.addressChecks).set({ nextAt: new Date("2026-12-02T14:59:59Z") }).where(eq(schema.addressChecks.orderId, unknown.id)); // due before the check's fixed "now" (was Date.now(), which failed after 15:00 UTC)
    await runAddressChecks({ fetcher: maps(() => IN_NEARBY), send: async (_t, b) => (sent.push(b), { sent: true }), now: new Date("2026-12-02T15:00:00Z") });
    const mark = (await addressMarks([unknown.id])).get(unknown.id);
    expect(mark).toMatch(/^Address is in nearby towns zone, customer paid for Kiryas Joel; delivery should be \$15\.00 \(charged \$10\.00\)$/);
    expect(sent.some((b) => b.includes("delivery should be $15.00 (charged $10.00)"))).toBe(true);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, unknown.id)))[0].deliveryFeeCents).toBe(1000);
    vi.unstubAllGlobals();
  });
});
