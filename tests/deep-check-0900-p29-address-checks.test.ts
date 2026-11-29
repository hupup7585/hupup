import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.setConfig({ testTimeout: 30_000 });

/* Deep check Nov 27, 9:00 AM, P29: the address re-checks ran on phone and website bookings that were never paid and
 * whose hold had already run out (they wait to be released by the 3-hourly job), so the Owner was texted "Address not
 * confirmed after 1 hour" (or "does not exist" / another zone) about a booking that was already dead. Now such a
 * booking is skipped (no map lookups, no text) until it is paid late; a paid booking is checked and texted as before. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/r2", () => ({ r2Ready: () => false, r2Put: async () => undefined, r2Delete: async () => undefined, r2Get: async () => new Response(null, { status: 404 }) }));
vi.mock("@/lib/voicemail", async (orig) => ({ ...(await orig<typeof import("@/lib/voicemail")>()), mainBox: async () => ({ notifySms: ["+18455550999"], notifyEmail: [] }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { deliveryQuote, lookupAddress, parseKml } from "@/lib/delivery-areas";
import { nextCheckAt, noteAddressCheck, runAddressChecks } from "@/lib/address-checks";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";

const square = (x: number, y: number, d: number) => `${x},${y},0 ${x + d},${y},0 ${x + d},${y + d},0 ${x},${y + d},0 ${x},${y},0`;
const pm = (name: string, coords: string) => `<Placemark><name>${name}</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${coords}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
const KML = `<kml><Document><Folder>${pm("Local Town", square(-74.2, 41.3, 0.1))}${pm("Local", square(-74.17, 41.33, 0.02))}</Folder></Document></kml>`;
const areas = parseKml(KML);
const S = { ...SETTING_DEFAULTS, deliveryAreas: JSON.stringify(areas) };

type Svc = "ok" | "fail" | "none";
const services = (g: Svc, c: Svc, o: Svc, at: [number, number] = [-74.16, 41.34]) => {
  const calls: string[] = [];
  const f = (async (url: string) => {
    const u = String(url);
    const name = u.includes("googleapis") ? "google" : u.includes("census.gov") ? "census" : "openstreetmap";
    calls.push(name);
    const mode = name === "google" ? g : name === "census" ? c : o;
    if (mode === "fail") throw new Error("timeout");
    if (name === "google") return new Response(JSON.stringify(mode === "ok" ? { status: "OK", results: [{ geometry: { location: { lng: at[0], lat: at[1] } }, address_components: [{ long_name: "Orange County", types: ["administrative_area_level_2"] }, { long_name: "New York", types: ["administrative_area_level_1"] }] }] } : { status: "ZERO_RESULTS", results: [] }));
    if (name === "census") return new Response(JSON.stringify({ result: { addressMatches: mode === "ok" ? [{ coordinates: { x: at[0], y: at[1] }, geographies: { Counties: [{ GEOID: "36071" }] } }] : [] } }));
    return new Response(JSON.stringify(mode === "ok" ? [{ lat: String(at[1]), lon: String(at[0]), address: { county: "Orange County", state: "New York" } }] : []));
  }) as unknown as typeof fetch;
  return { f, calls };
};

const T0 = new Date("2026-11-17T15:00:00Z"); // a Tuesday, 10 AM in New York
const at = (min: number) => new Date(T0.getTime() + min * 60_000);
const sent: { to: string; body: string }[] = [];
const send = async (to: string, body: string) => (sent.push({ to, body }), { sent: true });

beforeAll(async () => {
  await saveSetting("deliveryAreas", S.deliveryAreas as never, null);
});
afterAll(() => {
  delete process.env.GOOGLE_MAPS_API_KEY;
});

describe("deep check 09:00 P29: no address texts about an unpaid booking whose hold ran out", () => {
  it("unpaid, hold ran out at 10 minutes: no text after the first hour; paid late: the text goes out", async () => {
    await saveSetting("deliveryAreas", S.deliveryAreas);
    const [c] = await db.insert(schema.customers).values({ name: "Leah Katz", phone: "+18455550129" }).returning();
    const [o] = await db
      .insert(schema.orders)
      .values({ status: "PENDING_PAYMENT", channel: "PHONE", customerId: c.id, eventDate: "2026-11-24", pickupDate: "2026-11-25", deliveryAddress: "14 Unknown Lane, Kiryas Joel, NY 10950", deliveryZone: "Kiryas Joel", deliveryFeeCents: 1000, totalCents: 20000, holdExpiresAt: at(10) })
      .returning();
    await noteAddressCheck(o.id, T0);
    const { f, calls } = services("fail", "fail", "fail");
    sent.length = 0;
    for (const m of [15, 30, 45, 60, 120]) await runAddressChecks({ fetcher: f, now: at(m), send });
    expect(sent).toEqual([]); // nothing about a dead booking
    expect(calls).toEqual([]); // and no map lookups for it
    // the customer pays late (still free): the booking is real, the checks go on and the Owner hears about it
    await db.update(schema.orders).set({ status: "CONFIRMED", paidCents: 20000, holdExpiresAt: null }).where(eq(schema.orders.id, o.id));
    await runAddressChecks({ fetcher: f, now: at(180), send });
    expect(sent.length).toBe(1);
    expect(sent[0].body).toContain("not confirmed");
  });
  it("unpaid but its hold is still on: checked as before", async () => {
    const [o] = await db
      .insert(schema.orders)
      .values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2026-11-24", pickupDate: "2026-11-25", deliveryAddress: "16 Unknown Lane, Kiryas Joel, NY 10950", deliveryZone: "Kiryas Joel", deliveryFeeCents: 1000, totalCents: 20000, holdExpiresAt: at(600) })
      .returning();
    await noteAddressCheck(o.id, T0);
    const { f, calls } = services("fail", "fail", "fail");
    await runAddressChecks({ fetcher: f, now: at(15), send });
    expect(calls.length).toBeGreaterThan(0);
  });
});
