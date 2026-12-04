import { dayRunLinks, type RouteLink } from "@/lib/delivery-route";

/**
 * Admin idea #6 (Dec 4, 2026): a real Google map on the Route Planner. Every option Off; today = the plain grid of pins.
 * - routeMapVia "grid" (today): the plain pin grid, no map service.
 * - routeMapVia "link" (free, no key, no account): an "Open in Google Maps" link per driver route (Google Maps URLs).
 * - routeMapVia "embed": a Google map of each route on the page (Maps Embed API). Google lists the Embed API as no
 *   charge, but it needs a browser key (GOOGLE_MAPS_EMBED_KEY) on a Google Cloud account with a card. Not set up.
 * - routeGoogleTimesOn (PAID, Off): "Check With Google" asks Google Routes for the real drive time of one route.
 *   Cost: about $0.005 per check ($5 per 1,000 after Google's free monthly use). Needs GOOGLE_MAPS_API_KEY.
 */
export const ROUTE_MAP_VIA = ["grid", "link", "embed"] as const;
export type RouteMapVia = (typeof ROUTE_MAP_VIA)[number];
export const ROUTE_MAP_LABEL: Record<RouteMapVia, string> = { grid: "Plain Grid (Today)", link: "Open in Google Maps Link (Free)", embed: "Google Map on the Page (Needs a Key)" };
export const ROUTES_CHECK_COST = "about $0.005 per check (Google Routes, $5 per 1,000 after the free monthly use)";

export function routeMapVia(st: Record<string, unknown>): RouteMapVia {
  const v = String(st.routeMapVia ?? "grid");
  return (ROUTE_MAP_VIA as readonly string[]).includes(v) ? (v as RouteMapVia) : "grid";
}
export const routeMapViaRule = (v: string) => ((ROUTE_MAP_VIA as readonly string[]).includes(v) ? null : `Choose one of: ${ROUTE_MAP_VIA.join(", ")}.`);
export const googleTimesOn = (st: Record<string, unknown>) => st.routeGoogleTimesOn === true;

/** Free Google Maps links for one driver's route, from the stock address (if saved) and back. */
export function routeLinks(addresses: (string | null)[], stockAddress: string | null): RouteLink[] {
  return dayRunLinks(addresses.map((a, i) => ({ key: String(i), address: a, label: "", done: false })), stockAddress).whole;
}

/** The Maps Embed API address for one route (up to 20 stops in between). Null with no key or fewer than one stop. */
export function embedUrl(key: string | undefined, addresses: (string | null)[], stockAddress: string | null): string | null {
  const list = addresses.map((a) => (a ?? "").replace(/\s+/g, " ").trim()).filter(Boolean);
  if (!key || !list.length) return null;
  const stock = (stockAddress ?? "").trim();
  const origin = stock || list[0];
  const rest = stock ? list : list.slice(1);
  const destination = stock || rest.at(-1) || list[0];
  const mid = (stock ? rest : rest.slice(0, -1)).slice(0, 20);
  const p = new URLSearchParams({ key, origin, destination, mode: "driving" });
  if (mid.length) p.set("waypoints", mid.join("|"));
  return `https://www.google.com/maps/embed/v1/directions?${p.toString()}`;
}

export class GoogleRouteError extends Error {}

/** PAID (routeGoogleTimesOn): one Google Routes request for the whole route. Returns minutes of driving and miles. */
export async function googleRouteCheck(addresses: string[], key: string | undefined, fetchImpl: typeof fetch = fetch): Promise<{ minutes: number; miles: number }> {
  const list = addresses.map((a) => a.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (!key) throw new GoogleRouteError("No Google Maps key is saved, so Google was not asked.");
  if (list.length < 2) throw new GoogleRouteError("A route needs at least two addresses.");
  if (list.length > 27) throw new GoogleRouteError("Google checks up to 25 stops in between; this route has more.");
  const body = { origin: { address: list[0] }, destination: { address: list.at(-1) }, intermediates: list.slice(1, -1).map((address) => ({ address })), travelMode: "DRIVE" };
  const r = await fetchImpl("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": "routes.duration,routes.distanceMeters" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new GoogleRouteError(`Google did not answer (${r.status}).`);
  const j = (await r.json()) as { routes?: { duration?: string; distanceMeters?: number }[] };
  const route = j.routes?.[0];
  const secs = Number(String(route?.duration ?? "").replace(/s$/, ""));
  if (!route || !Number.isFinite(secs)) throw new GoogleRouteError("Google found no driving route.");
  return { minutes: Math.round(secs / 60), miles: Math.round(((route.distanceMeters ?? 0) / 1609.344) * 10) / 10 };
}
