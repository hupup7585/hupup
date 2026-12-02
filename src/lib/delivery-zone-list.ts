/**
 * Delivery zones as a list (new plan item 57, Abraham, Dec 2, 2026), Admin > Delivery settings. On top of the shapes
 * from the Google map (src/lib/delivery-areas.ts): each zone can be turned off and kept, moved up or down, and given the
 * Kiryas Joel prices or the outside Kiryas Joel prices; the map link, how close to a line counts as on it (10 meters) and
 * the counties we deliver to outside every zone. A new zone is drawn on the Google map, then Reload the map; a shape
 * itself is changed there too. Empty settings = exactly today: every zone on, in map order, the "Local" shape with the
 * Kiryas Joel prices and every other zone the outside prices, 10 meters, Orange County, NY only.
 */
export const ZONE_LIST_KEY = "deliveryZoneList";
export type ZoneGroup = "kj" | "out";
export type ZoneRule = { group?: ZoneGroup; off?: boolean };
export type ZoneList = { zones: Record<string, ZoneRule>; order: string[] };
export const EMPTY_ZONE_LIST: ZoneList = { zones: {}, order: [] };

export const LINE_METERS = { default: 10, min: 0, max: 50 } as const;

/** Counties we can deliver to outside every zone (Census county codes). Orange County, NY is today's only one. */
export const NEARBY_COUNTIES: { geoid: string; name: string }[] = [
  { geoid: "36071", name: "Orange County, NY" },
  { geoid: "36087", name: "Rockland County, NY" },
  { geoid: "36105", name: "Sullivan County, NY" },
  { geoid: "36111", name: "Ulster County, NY" },
  { geoid: "36027", name: "Dutchess County, NY" },
  { geoid: "36079", name: "Putnam County, NY" },
  { geoid: "36119", name: "Westchester County, NY" },
  { geoid: "34037", name: "Sussex County, NJ" },
  { geoid: "34031", name: "Passaic County, NJ" },
  { geoid: "34003", name: "Bergen County, NJ" },
];
export const DEFAULT_COUNTIES = ["36071"];

/** "Rockland County" + "New York" (as the map services name them) -> "36087"; another county -> "other". */
export function countyCodeOf(county: string, state: string): string {
  const st = /new york|^ny$/i.test(state.trim()) ? "NY" : /new jersey|^nj$/i.test(state.trim()) ? "NJ" : "";
  const base = county.replace(/\s+county$/i, "").trim().toLowerCase();
  const hit = NEARBY_COUNTIES.find((c) => c.name.toLowerCase() === `${base} county, ${st.toLowerCase()}`);
  return hit?.geoid ?? "other";
}

export function parseZoneList(raw: string): { ok: true; value: ZoneList } | { ok: false; error: string } {
  if (!raw.trim()) return { ok: true, value: { zones: {}, order: [] } };
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { ok: false, error: "The zone list could not be read." };
  }
  const o = (v ?? {}) as { zones?: unknown; order?: unknown };
  if (typeof o !== "object" || Array.isArray(o)) return { ok: false, error: "The zone list could not be read." };
  const zones: Record<string, ZoneRule> = {};
  if (o.zones !== undefined) {
    if (!o.zones || typeof o.zones !== "object" || Array.isArray(o.zones)) return { ok: false, error: "The zone list could not be read." };
    for (const [id, r] of Object.entries(o.zones as Record<string, unknown>)) {
      const rr = (r ?? {}) as { group?: unknown; off?: unknown };
      if (rr.group !== undefined && rr.group !== "kj" && rr.group !== "out") return { ok: false, error: "Each zone has the Kiryas Joel prices or the outside prices." };
      if (rr.off !== undefined && typeof rr.off !== "boolean") return { ok: false, error: "Each zone is on or off." };
      zones[id.slice(0, 200)] = { ...(rr.group ? { group: rr.group as ZoneGroup } : {}), ...(rr.off ? { off: true } : {}) };
    }
  }
  const order = Array.isArray(o.order) ? o.order.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 200)) : [];
  if (order.length > 500) return { ok: false, error: "Too many zones." };
  return { ok: true, value: { zones, order: [...new Set(order)] } };
}

export const checkZoneListSetting = (raw: string) => {
  const r = parseZoneList(raw);
  return r.ok ? null : r.error;
};

export function lineMetersOf(raw: unknown): number {
  const n = Number(raw);
  return raw !== undefined && raw !== null && raw !== "" && Number.isFinite(n) && n >= LINE_METERS.min && n <= LINE_METERS.max ? n : LINE_METERS.default;
}

/** The counties set in Admin (empty or unreadable = Orange County, NY only). */
export function countiesOf(raw: unknown): string[] {
  const list = String(raw ?? "").split(/[\n,]/).map((x) => x.trim()).filter((x) => NEARBY_COUNTIES.some((c) => c.geoid === x));
  return list.length ? [...new Set(list)] : DEFAULT_COUNTIES;
}

export const checkCountiesSetting = (raw: string) => {
  const parts = raw.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
  const bad = parts.find((x) => !NEARBY_COUNTIES.some((c) => c.geoid === x));
  return bad ? `Unknown county: ${bad}.` : null;
};

/** Only a shared Google My Maps file (KML) can be the delivery map. Empty = today's map. */
export const checkMapUrlSetting = (raw: string) => {
  const t = raw.trim();
  if (!t) return null;
  return /^https:\/\/www\.google\.com\/maps\/d\/(u\/\d+\/)?(kml|viewer|edit)\?[^\s]*\bmid=[A-Za-z0-9_-]+/.test(t) ? null : "Paste the link of a Google My Maps map (it has mid= in it).";
};

/** The map file to download: the Owner's map link turned into its KML address, else today's map. */
export function mapKmlUrl(raw: unknown, fallback: string): string {
  const t = String(raw ?? "").trim();
  const mid = /\bmid=([A-Za-z0-9_-]+)/.exec(t)?.[1];
  return t && !checkMapUrlSetting(t) && mid ? `https://www.google.com/maps/d/kml?mid=${mid}&forcekml=1` : fallback;
}

/** The zones in use: off ones left out, in the Owner's order (zones not in the order follow in map order), each with its price group. */
export function applyZoneList<T extends { id: string; group?: ZoneGroup }>(areas: T[], raw: unknown): T[] {
  const r = parseZoneList(typeof raw === "string" ? raw : "");
  const list = r.ok ? r.value : EMPTY_ZONE_LIST;
  const pos = (id: string) => {
    const i = list.order.indexOf(id);
    return i < 0 ? list.order.length + areas.findIndex((a) => a.id === id) : i;
  };
  return areas
    .filter((a) => !list.zones[a.id]?.off)
    .map((a) => (list.zones[a.id]?.group ? { ...a, group: list.zones[a.id].group } : a))
    .sort((a, b) => pos(a.id) - pos(b.id));
}

export type ZoneOp = { op: "set"; id: string; rule: ZoneRule } | { op: "move"; id: string; dir: -1 | 1; ids: string[] };
export function applyZoneOp(list: ZoneList, o: ZoneOp): { ok: true; value: ZoneList } | { ok: false; error: string } {
  const next: ZoneList = { zones: { ...list.zones }, order: [...list.order] };
  if (o.op === "set") {
    next.zones[o.id] = o.rule;
  } else {
    // the full order as shown, then one step up or down
    const order = [...next.order.filter((id) => o.ids.includes(id)), ...o.ids.filter((id) => !next.order.includes(id))];
    const i = order.indexOf(o.id);
    const j = i + o.dir;
    if (i < 0 || j < 0 || j >= order.length) return { ok: false, error: "That zone cannot move further." };
    [order[i], order[j]] = [order[j], order[i]];
    next.order = order;
  }
  return parseZoneList(JSON.stringify(next));
}

/** Every zone (off ones too, marked), in the Owner's order, for the Admin list. */
export function zonesForAdmin<T extends { id: string; group?: ZoneGroup }>(areas: T[], raw: unknown): (T & { off: boolean })[] {
  const r = parseZoneList(typeof raw === "string" ? raw : "");
  const list = r.ok ? r.value : EMPTY_ZONE_LIST;
  const pos = (id: string) => {
    const i = list.order.indexOf(id);
    return i < 0 ? list.order.length + areas.findIndex((a) => a.id === id) : i;
  };
  return areas
    .map((a) => ({ ...a, ...(list.zones[a.id]?.group ? { group: list.zones[a.id].group } : {}), off: Boolean(list.zones[a.id]?.off) }))
    .sort((a, b) => pos(a.id) - pos(b.id));
}
