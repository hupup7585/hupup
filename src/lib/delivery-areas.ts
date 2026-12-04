import { db, schema } from "@/lib/db";
import { promoCents } from "@/lib/fees-tax";
import { eq } from "drizzle-orm";
import { applyZoneList, countiesOf, countyCodeOf, lineMetersOf, mapKmlUrl } from "@/lib/delivery-zone-list";

/**
 * Delivery fees by map area (Abraham, Nov 15, 2026). The source is his Google My Maps "Price list"; the live site
 * downloads its shapes (KML) during each live build and when the Owner presses "Reload the map" in Admin. The Owner
 * can rename each area and change its price; a reload keeps those edits. An address is placed on the map with the
 * free US Census address service (OpenStreetMap as a backup); no key and no cost. The house decides the price, never
 * the street, and nobody changes it by hand (prices: RULE_CENTS). Not found = the address is asked for again.
 */
export const DELIVERY_MAP_KML = "https://www.google.com/maps/d/kml?mid=1Wuj9Q746oXbWSeTPs0nO7yVpJ0En6N8&forcekml=1";

export type Ring = [number, number][]; // [longitude, latitude]
export type DeliveryArea = { id: string; mapName: string; name: string; priceCents: number | null; polygons: Ring[]; /** new plan item 57: the prices this zone uses (set on Delivery settings); none = by its map name */ group?: "kj" | "out" };

const text = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

/** Areas from the map file: every placemark with a shape (names only; prices follow the rule). */
export function parseKml(kml: string): DeliveryArea[] {
  const out: DeliveryArea[] = [];
  const folders = [...kml.matchAll(/<Folder>([\s\S]*?)<\/Folder>/g)].map((m) => m[1]);
  const chunks = folders.length ? folders : [kml];
  for (const chunk of chunks) {
    for (const pm of chunk.matchAll(/<Placemark>([\s\S]*?)<\/Placemark>/g)) {
      const body = pm[1];
      const polys = [...body.matchAll(/<outerBoundaryIs>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/g)].map((c) =>
        c[1]
          .trim()
          .split(/\s+/)
          .map((p) => p.split(",").map(Number))
          .filter((p) => p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
          .map((p) => [p[0], p[1]] as [number, number]),
      );
      if (!polys.length || polys.every((r) => r.length < 3)) continue;
      const mapName = text(/<name>([\s\S]*?)<\/name>/.exec(body)?.[1] ?? "Area");
      const plain = mapName.replace(/\$\s*\d+(?:\.\d{1,2})?/g, "").replace(/^[\s:,-]+|[\s:,-]+$/g, "") || mapName;
      // The price comes from Abraham's rule (RULE_CENTS), never from the map's labels; shown here for Admin only
      const area = { id: `${mapName}#${out.filter((a) => a.mapName === mapName).length}`, mapName, name: plain, priceCents: 0, polygons: polys.filter((r) => r.length >= 3) };
      out.push({ ...area, priceCents: /^\s*local\s*$/i.test(plain) ? 1000 : 1500 });
    }
  }
  return out;
}

export function inRing([x, y]: [number, number], ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const ringArea = (r: Ring) => Math.abs(r.reduce((s, [x, y], i) => s + x * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * y, 0) / 2);

/** Distance in meters from a point to a shape's edge (good enough at this size). */
function metersToEdge([x, y]: [number, number], ring: Ring): number {
  const kx = 111_320 * Math.cos((y * Math.PI) / 180);
  const ky = 110_540;
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const ax = (ring[j][0] - x) * kx, ay = (ring[j][1] - y) * ky, bx = (ring[i][0] - x) * kx, by = (ring[i][1] - y) * ky;
    const dx = bx - ax, dy = by - ay;
    const t = dx || dy ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
/** A house this close to a zone line counts as on the line. */
export const ON_LINE_METERS = 10;

/** Is this the KJ line (the map's "Local" shape)? */
export const isLocalArea = (a: DeliveryArea) => (a.group ? a.group === "kj" : /^\s*local\s*$/i.test(a.mapName.replace(/\$\s*\d+(\.\d+)?/g, "").replace(/[^a-z\s]/gi, " ")));

/**
 * Delivery prices (Abraham, Nov 15, 2026), one rule, from the house's spot only (never the map's price labels):
 * inside the KJ line (Local) $10; inside any other colored area $15 (Chester and Ruach Hchaim too); outside every
 * colored area $20. A house on a zone line (within ON_LINE_METERS) gets the lower price.
 */
export const RULE_CENTS = { local: 1000, area: 1500, outside: 2000 } as const;

/** The Owner's zone prices (Admin, Delivery settings), with Abraham's rule as the default. */
export type ZonePrices = { deliveryFeeKjCents?: string; deliveryFeeAreaCents?: string; deliveryFeeOutsideCents?: string; deliveryPromoOn?: boolean | string; deliveryPromoStart?: string; deliveryPromoEnd?: string } & import("@/lib/fees-tax").PromoPrices;
/** Free delivery promo prices (Abraham, Nov 17, 2026): KJ free, nearby towns $10; the $20 zone is unchanged. */
export const PROMO_CENTS = { local: 0, area: 1000 } as const;

const cents = (v: string | undefined, fallback: number) => (v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : fallback);

/**
 * Is the free delivery promo on for this delivery? Counted by the delivery date (Abraham, Nov 17, 2026): on, and the
 * delivery date within the start and end dates (blank = open). A Date means that day in Eastern time.
 */
export function deliveryPromoActive(s: ZonePrices, when: Date | string = new Date()): boolean {
  if (!(s.deliveryPromoOn === true || s.deliveryPromoOn === "true")) return false;
  const today = typeof when === "string" ? when.slice(0, 10) : when.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  if (s.deliveryPromoStart && today < s.deliveryPromoStart) return false;
  if (s.deliveryPromoEnd && today > s.deliveryPromoEnd) return false;
  return true;
}

/** The delivery fee for a zone: the Owner's prices, or the promo price while the promo is on. */
export function zoneFee(kind: "local" | "area" | "outside", s: ZonePrices = {}, now: Date | string = new Date()): number {
  // Item 51 (Abraham, Dec 2, 2026): the promo price per zone from General settings > Fees and Tax (defaults: PROMO_CENTS)
  if (deliveryPromoActive(s, now)) {
    const p = promoCents(kind, s);
    if (p !== null) return p;
  }
  if (kind === "local") return cents(s.deliveryFeeKjCents, RULE_CENTS.local);
  if (kind === "area") return cents(s.deliveryFeeAreaCents, RULE_CENTS.area);
  return cents(s.deliveryFeeOutsideCents, RULE_CENTS.outside);
}

export const zoneKind = (a: DeliveryArea | null): "local" | "area" | "outside" => (!a ? "outside" : isLocalArea(a) ? "local" : "area");

/** The zones a house is in or on the line of. */
export function areasAt(lng: number, lat: number, areas: DeliveryArea[], meters: number = ON_LINE_METERS): DeliveryArea[] {
  return areas.filter((a) => a.polygons.some((r) => inRing([lng, lat], r) || metersToEdge([lng, lat], r) <= meters));
}

/** The zone that sets the price: the KJ line wins when the house is in it or on its line. */
export function areaAt(lng: number, lat: number, areas: DeliveryArea[], meters: number = ON_LINE_METERS): DeliveryArea | null {
  const hits = areasAt(lng, lat, areas, meters);
  return hits.find(isLocalArea) ?? hits[0] ?? null;
}

/**
 * Payments decision Y2 alternative: a house on the line between zones pays the higher price (Owner choice
 * zoneLinePrice "higher"; "lower" = areaAt, today). A zone outside the Kiryas Joel line wins, then the higher zone price.
 */
export function areaAtHigher(lng: number, lat: number, areas: DeliveryArea[], meters: number = ON_LINE_METERS, s: ZonePrices = {}, now: Date | string = new Date()): DeliveryArea | null {
  const hits = areasAt(lng, lat, areas, meters);
  return hits.slice().sort((x, y) => Number(isLocalArea(x)) - Number(isLocalArea(y)) || priceFor(y, s, now) - priceFor(x, s, now))[0] ?? null;
}

export function priceFor(a: DeliveryArea | null, s: ZonePrices = {}, now: Date | string = new Date()): number {
  return zoneFee(zoneKind(a), s, now);
}

/** A point inside an area (for the build's one-address-per-area test). */
export function pointInside(a: DeliveryArea): [number, number] | null {
  const r = a.polygons.slice().sort((p, q) => ringArea(q) - ringArea(p))[0];
  if (!r) return null;
  const cx = r.reduce((s, p) => s + p[0], 0) / r.length;
  const cy = r.reduce((s, p) => s + p[1], 0) / r.length;
  if (inRing([cx, cy], r)) return [cx, cy];
  for (let k = 1; k < r.length - 1; k++) {
    const m: [number, number] = [(r[0][0] + r[k][0] + r[k + 1][0]) / 3, (r[0][1] + r[k][1] + r[k + 1][1]) / 3];
    if (inRing(m, r)) return m;
  }
  return null;
}

/* ---- Placing an address on the map ---- */

const normalizeAddress = (a: string) => a.trim().replace(/\s+/g, " ").toLowerCase();
/** Most callers say the street and town; New York is added when the address has no state. */
export const withState = (a: string) => (/\b(ny|new york)\b/i.test(a) ? a : `${a}, NY`);

/** Neon free plan (Nov 26, 2026): addresses already looked up are kept in memory too (a page pricing many orders). */
const GEO_MEMO = new Map<string, GeoHit>();
/** `rough`: the service only placed a whole town, city, county or ZIP (not a house or a street). Amsterdam fix (Abraham,
 *  Dec 2, 2026, 6:39 PM ET): "6 Amsterdam" was placed in the city of Amsterdam, NY, and said "outside". A rough hit never
 *  decides the price and is never saved. */
export type GeoHit = { lng: number; lat: number; source: string; county?: string | null; rough?: boolean };
/** Google result types that place a house or a street; anything else (locality, postal_code, county...) is rough. */
const GOOGLE_PRECISE = ["street_address", "premise", "subpremise", "route", "intersection", "establishment", "point_of_interest"];
/** OpenStreetMap kinds that are a whole place, not a house or a street. */
const OSM_ROUGH = /^(city|town|village|hamlet|municipality|county|state|state_district|country|postcode|suburb|neighbourhood|quarter|borough|city_district|region|locality|administrative)$/;
export type GeoLookup = { found: GeoHit | null; allAnswered: boolean; tried: string[] };
export type GeoOptions = { census?: boolean; osm?: boolean; fresh?: boolean; /** OT-15: Google Maps first only when the Owner turned it on (costs money past the free credit) */ google?: boolean; /** Decided item O20: the order the services are asked ("google_census_osm" = today) */ order?: string };

/** Decided item O20 (Abraham, Nov 27, 2026): Google (if on), Census, then OpenStreetMap (today); the other orders are choices. */
export const GEO_ORDERS: Record<string, string[]> = {
  google_census_osm: ["google", "census", "openstreetmap"],
  google_osm_census: ["google", "openstreetmap", "census"],
  census_osm_google: ["census", "openstreetmap", "google"],
  osm_census_google: ["openstreetmap", "census", "google"],
};

/** About 4.5 seconds per map service, so all three stay well under Twilio's 15 seconds (Abraham, Nov 27, 2026). */
export const GEO_TRY_MS = 4500;
let lastOsmAt = 0;

/**
 * Address check with two backups (Abraham, Nov 27, 2026, 2:02 AM): the main map service (Google, used only when a
 * GOOGLE_MAPS_API_KEY is set), then backup 1, the free US Census Bureau geocoder (no key), then backup 2, OpenStreetMap
 * Nominatim (free; at most one request a second, with a User-Agent naming Hup Up Attractions). Each backup can be turned
 * off in Admin (Delivery settings). The first that answers with a house decides; its county comes along when it gives one.
 * `allAnswered` is true only when every service tried really answered "no such address" (not a timeout or an error).
 */
export async function lookupAddress(address: string, fetcher: typeof fetch = fetch, opts: GeoOptions = {}): Promise<GeoLookup> {
  const tried: string[] = [];
  let allAnswered = true;
  type Look = { found: GeoHit | null; answered: boolean };
  const google = async (): Promise<Look> => {
    const key = process.env.GOOGLE_MAPS_API_KEY;
    try {
      const r = await fetcher(`https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(withState(address))}&components=country:US&key=${encodeURIComponent(String(key))}`, { signal: AbortSignal.timeout(GEO_TRY_MS) });
      if (!r.ok) return { found: null, answered: false };
      const j = (await r.json()) as { status?: string; results?: { types?: string[]; geometry?: { location?: { lat: number; lng: number } }; address_components?: { long_name: string; types: string[] }[]; partial_match?: boolean }[] };
      if (j.status === "ZERO_RESULTS") return { found: null, answered: true };
      const hit = j.status === "OK" ? j.results?.find((x) => !x.partial_match) ?? null : null;
      const loc = hit?.geometry?.location;
      if (!loc) return { found: null, answered: false };
      const comp = (t: string) => hit?.address_components?.find((c) => c.types.includes(t))?.long_name ?? "";
      const county = comp("administrative_area_level_2") ? countyCodeOf(comp("administrative_area_level_2"), comp("administrative_area_level_1")) : null;
      const rough = Array.isArray(hit?.types) && !hit!.types.some((t) => GOOGLE_PRECISE.includes(t));
      return { found: { lng: loc.lng, lat: loc.lat, source: "google", county, ...(rough ? { rough: true } : {}) }, answered: true };
    } catch {
      return { found: null, answered: false };
    }
  };
  const census = async (): Promise<Look> => {
    try {
      const r = await fetcher(`https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress?benchmark=Public_AR_Current&vintage=Current_Current&layers=Counties&format=json&address=${encodeURIComponent(withState(address))}`, { signal: AbortSignal.timeout(GEO_TRY_MS) });
      if (!r.ok) return { found: null, answered: false };
      const j = (await r.json()) as { result?: { addressMatches?: { coordinates?: { x: number; y: number }; geographies?: { Counties?: { GEOID?: string }[] } }[] } };
      const m = j.result?.addressMatches?.[0];
      const c = m?.coordinates;
      return { found: c ? { lng: c.x, lat: c.y, source: "census", county: m?.geographies?.Counties?.[0]?.GEOID ?? null } : null, answered: Boolean(j.result) };
    } catch {
      return { found: null, answered: false };
    }
  };
  const osm = async (): Promise<Look> => {
    try {
      const wait = lastOsmAt + 1000 - Date.now(); // never more than one request a second
      if (wait > 0) await new Promise((res) => setTimeout(res, wait));
      lastOsmAt = Date.now();
      const r = await fetcher(`https://nominatim.openstreetmap.org/search?format=json&limit=1&addressdetails=1&countrycodes=us&q=${encodeURIComponent(withState(address))}`, { headers: { "user-agent": "HupUpAttractions-Bookings/1.0 (Hup Up Attractions delivery address check)" }, signal: AbortSignal.timeout(GEO_TRY_MS) });
      if (!r.ok) return { found: null, answered: false };
      const j = (await r.json()) as { lat?: string; lon?: string; class?: string; type?: string; addresstype?: string; address?: { county?: string; state?: string } }[];
      if (!Array.isArray(j)) return { found: null, answered: false };
      const a = j[0];
      const county = a?.address?.county ? countyCodeOf(a.address.county, a.address.state ?? "") : null;
      // a house can come back as class "place", type "house": only whole places (city, town, ZIP...) are rough
      const rough = a?.class === "boundary" || OSM_ROUGH.test(String(a?.addresstype ?? "")) || (a?.class === "place" && OSM_ROUGH.test(String(a?.type ?? "")));
      return { found: a?.lat && a?.lon ? { lng: Number(a.lon), lat: Number(a.lat), source: "openstreetmap", county, ...(rough ? { rough: true } : {}) } : null, answered: true };
    } catch {
      return { found: null, answered: false };
    }
  };
  const steps: [string, () => Promise<Look>][] = [];
  if (process.env.GOOGLE_MAPS_API_KEY && opts.google !== false) steps.push(["google", google]);
  if (opts.census !== false) steps.push(["census", census]);
  if (opts.osm !== false) steps.push(["openstreetmap", osm]);
  const order = GEO_ORDERS[opts.order ?? ""] ?? GEO_ORDERS.google_census_osm;
  steps.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  let rough: GeoHit | null = null;
  for (const [name, run] of steps) {
    tried.push(name);
    const r = await run();
    if (r.found && !r.found.rough) return { found: r.found, allAnswered: false, tried };
    if (r.found) rough ??= r.found; // a town-only answer: the next service may still place the house
    if (!r.answered) allAnswered = false;
  }
  if (rough) return { found: rough, allAnswered: false, tried };
  return { found: null, allAnswered: allAnswered && tried.length > 0, tried };
}

/** A house on the map (from the saved list first). A lookup that failed is never saved as "not found" (Nov 27, 2026). */
export async function geocode(address: string, fetcher: typeof fetch = fetch, opts: GeoOptions = {}): Promise<GeoHit | null> {
  return (await geocodeDetail(address, fetcher, opts)).found;
}

export async function geocodeDetail(address: string, fetcher: typeof fetch = fetch, opts: GeoOptions = {}): Promise<GeoLookup> {
  const key = normalizeAddress(address);
  if (!opts.fresh) {
    if (!process.env.VITEST && GEO_MEMO.has(key)) return { found: GEO_MEMO.get(key)!, allAnswered: false, tried: [] };
    const [hit] = await db.select().from(schema.geocodeCache).where(eq(schema.geocodeCache.address, key)).limit(1);
    // older "none" rows (from before Nov 27, 2026) are ignored: the address is looked up again
    if (hit && hit.lat !== null && hit.lng !== null) {
      const v = { lng: hit.lng, lat: hit.lat, source: hit.source };
      if (GEO_MEMO.size > 2000) GEO_MEMO.clear();
      GEO_MEMO.set(key, v);
      return { found: v, allAnswered: false, tried: [] };
    }
  }
  const r = await lookupAddress(address, fetcher, opts);
  if (r.found && !r.found.rough) {
    await db
      .insert(schema.geocodeCache)
      .values({ address: key, lat: r.found.lat, lng: r.found.lng, source: r.found.source })
      .onConflictDoUpdate({ target: schema.geocodeCache.address, set: { lat: r.found.lat, lng: r.found.lng, source: r.found.source } });
  }
  return r;
}

/** Orange County, New York (Census county code). */
export const ORANGE_COUNTY_NY = "36071";
const countyCache = new Map<string, string | null>();

/**
 * Which county a spot is in, from the free US Census service (no key). Used only for houses outside every colored area:
 * those pay the "anywhere else in Orange County" price, and only inside Orange County, NY (Abraham, Nov 17, 2026).
 * Null when the service can't answer (then the house is not refused for that reason).
 */
export async function countyAt(lng: number, lat: number, fetcher: typeof fetch = fetch): Promise<string | null> {
  const k = `${lng.toFixed(5)},${lat.toFixed(5)}`;
  if (countyCache.has(k)) return countyCache.get(k) ?? null;
  let geoid: string | null = null;
  try {
    const r = await fetcher(`https://geocoding.geo.census.gov/geocoder/geographies/coordinates?x=${lng}&y=${lat}&benchmark=Public_AR_Current&vintage=Current_Current&layers=Counties&format=json`, { signal: AbortSignal.timeout(GEO_TRY_MS) });
    const j = (await r.json().catch(() => ({}))) as { result?: { geographies?: { Counties?: { GEOID?: string }[] } } };
    geoid = j.result?.geographies?.Counties?.[0]?.GEOID ?? null;
  } catch {
    geoid = null;
  }
  if (geoid) countyCache.set(k, geoid);
  return geoid;
}

/* ---- Saved areas ---- */

export function savedAreas(json: string | null | undefined): DeliveryArea[] {
  try {
    const a = JSON.parse(json || "[]");
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
}

/** New shapes from the map, keeping the Owner's own names for areas already there (prices always follow the rule). */
export function mergeAreas(fromMap: DeliveryArea[], old: DeliveryArea[]): DeliveryArea[] {
  return fromMap.map((a) => {
    const before = old.find((o) => o.id === a.id);
    return before ? { ...a, name: before.name } : a;
  });
}

export async function reloadDeliveryMap(fetcher: typeof fetch = fetch, mapUrl?: string): Promise<{ ok: boolean; message: string; areas?: DeliveryArea[] }> {
  const { getSettings, saveSetting } = await import("@/lib/settings");
  // mapUrl: a new link being saved (audit, Dec 2, 2026), read before the link itself is saved
  const url = mapKmlUrl(mapUrl ?? (await getSettings()).deliveryMapUrl, DELIVERY_MAP_KML);
  let kml = "";
  try {
    const r = await fetcher(url, { signal: AbortSignal.timeout(15000) });
    kml = r.ok ? await r.text() : "";
  } catch {
    kml = "";
  }
  const fromMap = parseKml(kml);
  if (!fromMap.length) return { ok: false, message: "The map could not be read. Check that it is still shared (anyone with the link can view), then try again." };
  const areas = mergeAreas(fromMap, savedAreas((await getSettings()).deliveryAreas));
  await saveSetting("deliveryAreas", JSON.stringify(areas), null);
  await saveSetting("deliveryAreasLoadedAt", new Date().toISOString(), null);
  return { ok: true, message: `Loaded ${areas.length} areas from your map.`, areas };
}

/* ---- The quote ---- */

/* ---- The street list (Hark, Nov 15, 2026): spelling hints; since order 1102 (Nov 30, 2026) also the price when no map service can place the house (fallbackQuote) ---- */

const SUFFIX: Record<string, string> = { rd: "road", dr: "drive", st: "street", ct: "court", blvd: "boulevard", ln: "lane", pl: "place", pkwy: "parkway", ave: "avenue", av: "avenue", tpke: "turnpike", rte: "route", hwy: "highway", cir: "circle", ter: "terrace", e: "east", w: "west", n: "north", s: "south" };
/** "12 Forest Rd., Apt 3, Monroe" -> "forest road" */
export function streetOf(address: string): string {
  const first = address.split(",")[0] ?? "";
  return first
    .toLowerCase()
    .replace(/\b(apt|apartment|unit|suite|ste|#)\s*\S+/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/^\s*\d+[a-z]?\s+/, "")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => SUFFIX[w] ?? w)
    .join(" ");
}
function editDistance(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
/** A street on the list that looks like what was typed ("Karlsberg Rd" -> "Karlsburg Road"), or null. */
export function spellingHint(address: string, list: string): string | null {
  const typed = streetOf(address);
  if (!typed) return null;
  const names = list.split("\n").map((x) => x.trim()).filter(Boolean);
  if (names.some((n) => streetOf(`0 ${n}`) === typed)) return null;
  let best: { n: string; d: number } | null = null;
  for (const n of names) {
    const d = editDistance(typed, streetOf(`0 ${n}`));
    if (!best || d < best.d) best = { n, d };
  }
  return best && best.d <= Math.max(2, Math.floor(typed.length / 5)) ? best.n : null;
}

export type DeliveryQuote = { ok: true; zone: string; feeCents: number; kind?: "local" | "area" | "outside"; source?: string; unconfirmed?: boolean; /** WF-30: the price of an Owner's ZIP or town rule, the booking's whole delivery charge exactly as set */ fixed?: boolean } | { ok: false; reason: "no_address" | "not_found" | "outside" | "no_price"; area?: string };

/**
 * The delivery fee for an address: the price of the map area it is in. Before the map is loaded, the older town-name
 * rule is used. No price is ever guessed: outside every area, a place the map service can't find, or an area with
 * not found = the address is asked for again.
 */
export async function deliveryQuote(address: string | null | undefined, s: ZonePrices & { deliveryAreas: string; zoneKjPlaces: string; zoneAreaPlaces: string; deliveryFeeKjCents: string; deliveryFeeAreaCents: string; localStreets?: string }, fetcher: typeof fetch = fetch, now: Date | string = new Date()): Promise<DeliveryQuote> {
  if (!address?.trim()) return { ok: false, reason: "no_address" };
  // New plan WF-30 (deliveryRulesOn, Off = today): the Owner's ZIP and town rules first; no rule fits = today's steps
  // below, or no price at all with deliveryRulesOnly (as an address outside every zone today)
  {
    const R = await import("@/lib/delivery-rules");
    const sx = s as unknown as Record<string, unknown>;
    if (R.deliveryRulesOn(sx)) {
      const r0 = R.ruleFor(address, R.parseDeliveryRules(sx.deliveryRules));
      // Main proof 3: State, Miles, Per mile and Max miles rules and the rule order (src/lib/delivery-miles.ts); with
      // none of those lines written this is exactly the ZIP or town rule above
      const M = await import("@/lib/delivery-miles");
      const hit = await M.ruleQuote(address, sx, r0 ? { cents: r0.cents, label: r0.label, line: r0.line ?? 0, type: r0.type } : null, async () => {
        const home = M.warehouseSpot(sx.warehouseLatLng);
        const g = home ? await geocodeDetail(address, fetcher, { census: true, osm: true, google: false, order: "" }) : null;
        return home && g?.found && !g.found.rough ? M.milesBetween(home, g.found) : null;
      });
      if (hit && "outside" in hit) return { ok: false, reason: "outside" };
      const r = hit;
      if (r) {
        const { deliveryZone } = await import("@/lib/pricing");
        return { ok: true, zone: r.label, feeCents: r.cents, kind: deliveryZone(address, s) === "kj" ? "local" : "area", source: "rule", fixed: true };
      }
      if (R.deliveryRulesOnly(sx)) return { ok: false, reason: "outside" };
    }
  }
  const extra = s as { deliveryZoneList?: unknown; zoneLineMeters?: unknown; deliveryCounties?: unknown };
  const areas = applyZoneList(savedAreas(s.deliveryAreas), extra.deliveryZoneList);
  if (!areas.length) {
    const { deliveryZone } = await import("@/lib/pricing");
    const z = deliveryZone(address, s);
    return z === "outside" ? { ok: false, reason: "outside" } : { ok: true, zone: z, feeCents: zoneFee(z === "kj" ? "local" : "area", s, now), kind: z === "kj" ? "local" : "area" };
  }
  // The house decides (Abraham, Nov 15, 2026): its spot on the map. Main service, then the two free backups (Nov 27, 2026)
  const on = (v: unknown) => v !== false && v !== "false";
  const opts = { census: on((s as { geoBackupCensusOn?: unknown }).geoBackupCensusOn), osm: on((s as { geoBackupOsmOn?: unknown }).geoBackupOsmOn), google: (await (await import("@/lib/setting-scope")).settingHere("geoGoogleOn")) === true, order: String((s as { geoOrder?: unknown }).geoOrder ?? "") };
  const first = await geocodeDetail(address, fetcher, opts);
  // Amsterdam fix: a town-only answer never places the house (and never says "outside")
  let at = first.found?.rough ? null : first.found;
  // Order 1102 (Abraham, Nov 30, 2026, 10:47 PM ET): one more try without the unit ("unit 103" can stop a lookup); found =
  // remembered for the address as typed too. Deep audit (Dec 1): only when the services answered "not found" (a quick
  // second look); when they did not answer at all, a second round would run past the phone's 15 seconds (Twilio), so the
  // street list prices it now and the automatic re-check tries the map again every 15 minutes
  const bare = withoutUnit(address);
  if (!at && bare !== address && first.allAnswered) {
    at = await geocode(bare, fetcher, { ...opts, fresh: true });
    if (at?.rough) at = null;
    if (at) await rememberHit(address, at).catch(() => undefined);
  }
  if (!at) {
    // Every map service failed (Abraham, Nov 27, 2026): the customer is not blocked. The price comes from the street
    // list, then the town they gave (Delivery settings); the order is marked and checked again later (fallbackQuote)
    const t = fallbackQuote(address, s, now);
    return t ?? { ok: false, reason: "not_found" };
  }
  const higher = String((s as { zoneLinePrice?: unknown }).zoneLinePrice ?? "lower") === "higher"; // Y2 ("lower" = today)
  const a = higher ? areaAtHigher(at.lng, at.lat, areas, lineMetersOf(extra.zoneLineMeters), s, now) : areaAt(at.lng, at.lat, areas, lineMetersOf(extra.zoneLineMeters));
  // Outside every colored area: Orange County, NY only (Abraham, Nov 17, 2026); since new plan item 57 the counties set
  // on Delivery settings (empty = Orange County, NY only)
  if (!a) {
    const county = at.county ?? (await countyAt(at.lng, at.lat, fetcher));
    if (county && !countiesOf(extra.deliveryCounties).includes(county)) {
      // Amsterdam fix: a street on the Kiryas Joel street list placed outside the delivery counties is a map mix-up
      // (Amsterdam Way, Kiryas Joel vs the city of Amsterdam, NY): the street list prices it, not confirmed, re-checked
      if (onLocalStreet(address, s.localStreets)) {
        const t = fallbackQuote(address, s, now);
        if (t?.ok) return t;
      }
      return { ok: false, reason: "outside" };
    }
  }
  return { ok: true, zone: a ? a.name : "Anywhere else in Orange County", feeCents: priceFor(a, s, now), kind: zoneKind(a), source: at.source };
}

/** "20 Austra Parkway, unit 103, Monroe, NY 10950" -> "20 Austra Parkway, Monroe, NY 10950" (for one more map try). */
export function withoutUnit(address: string): string {
  return address
    .replace(/\b(apt|apartment|unit|suite|ste|fl|floor)\.?\s*#?\s*[a-z0-9-]+\b/gi, "")
    .replace(/#\s*[a-z0-9-]+\b/gi, "")
    .replace(/\s*,\s*(,\s*)+/g, ", ")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+,/g, ",")
    .replace(/^[\s,]+|[\s,]+$/g, "")
    .trim();
}

async function rememberHit(address: string, hit: GeoHit) {
  await db
    .insert(schema.geocodeCache)
    .values({ address: normalizeAddress(address), lat: hit.lat, lng: hit.lng, source: hit.source })
    .onConflictDoUpdate({ target: schema.geocodeCache.address, set: { lat: hit.lat, lng: hit.lng, source: hit.source } });
}

/** The street is on Delivery settings' "Kiryas Joel $10 streets" list (the same spelling rules as the spelling hint). */
export function onLocalStreet(address: string, list: string | undefined): boolean {
  const typed = streetOf(address);
  if (!typed) return false;
  return String(list ?? "").split("\n").map((x) => x.trim()).filter(Boolean).some((n) => {
    const full = streetOf(`0 ${n}`);
    if (full === typed) return true;
    // Amsterdam fix: the name typed without its kind ("6 Amsterdam" = Amsterdam Way, "Austra" = Austra Parkway)
    const w = full.split(" ");
    return w.length > 1 && STREET_KINDS.has(w[w.length - 1]) && w.slice(0, -1).join(" ") === typed;
  });
}
const STREET_KINDS = new Set(["road", "drive", "street", "court", "boulevard", "lane", "place", "parkway", "avenue", "turnpike", "route", "highway", "circle", "terrace", "way", "trail", "loop", "path", "square", "row", "extension", "plaza"]);

/** The ZIP and town name Kiryas Joel shares with the nearby town of Monroe: on their own they never decide the price. */
const SHARED_TOWN = /\b(monroe|10950)\b/i;

/**
 * The price when no map service could place the house (order 1102, Abraham, Nov 30, 2026, 10:47 PM ET):
 * 1. a street on the Kiryas Joel street list (Austra Parkway...) in Kiryas Joel, Monroe or 10950 (or no town): Kiryas Joel;
 * 2. "Monroe" or 10950 alone (Kiryas Joel's mail also says Monroe, NY 10950): never the higher price by that word; the
 *    Kiryas Joel price, and the order is marked "Delivery price needs checking" for staff (needsCheck);
 * 3. otherwise the town lists as before.
 * Every one of these is "not confirmed": the address is checked again automatically.
 */
export function fallbackQuote(address: string, s: ZonePrices & { zoneKjPlaces: string; zoneAreaPlaces: string; zoneCountyPlaces?: string; localStreets?: string }, now: Date | string = new Date()): (DeliveryQuote & { needsCheck?: boolean }) | null {
  const t = townQuote(address, s, now);
  const kjTown = t?.ok && t.kind === "local";
  const shared = SHARED_TOWN.test(address) && !kjTown && (!t || (t.ok && t.kind === "area"));
  const local = (source: string, needsCheck: boolean) => ({ ok: true as const, zone: "Kiryas Joel", feeCents: zoneFee("local", s, now), kind: "local" as const, source, unconfirmed: true, ...(needsCheck ? { needsCheck: true } : {}) });
  if (onLocalStreet(address, s.localStreets) && (kjTown || shared || !t)) return local("streets", false);
  if (shared) return local("town", true);
  return t;
}

/** The town lists in Delivery settings: Kiryas Joel zone, nearby towns, the rest of Orange County. Null = no town matched. */
export function townQuote(address: string, s: ZonePrices & { zoneKjPlaces: string; zoneAreaPlaces: string; zoneCountyPlaces?: string }, now: Date | string = new Date()): DeliveryQuote | null {
  const norm = (x: string) => ` ${x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  const a = norm(address);
  const has = (list: string | undefined) => String(list ?? "").split("\n").map((x) => x.trim()).filter(Boolean).some((p) => a.includes(norm(p)));
  const kind: "local" | "area" | "outside" | null = has(s.zoneKjPlaces) ? "local" : has(s.zoneAreaPlaces) ? "area" : has(s.zoneCountyPlaces) ? "outside" : null;
  if (!kind) return null;
  const zone = kind === "local" ? "Kiryas Joel" : kind === "area" ? "Nearby towns" : "Anywhere else in Orange County";
  return { ok: true, zone, feeCents: zoneFee(kind, s, now), kind, source: "town", unconfirmed: true };
}

export const QUOTE_WHY: Record<string, string> = {
  no_address: "there is no delivery address",
  not_found: "the address could not be found on the map: check the spelling of the house number, street, town and ZIP",
  outside: "the house is outside the delivery area (Orange County, NY only)",
  no_price: "its area has no price yet",
};
