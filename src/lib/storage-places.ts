/**
 * Storage places (deep check A-34, Abraham, Dec 2, 2026, 8:40 PM ET): for when stock is kept in two garages. Off until a
 * second place is added: storagePlaces is a list, one per line, "Name: address". With none or one, everything stays as
 * today (Delivery settings' stock address is the route start). With two or more, Deliveries offers "Start From" per
 * place and the route starts and ends there; a unit's Storage Location can pick a place by name.
 */
export type StoragePlace = { name: string; address: string };

export function parsePlaces(raw: unknown): StoragePlace[] {
  return String(raw ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const i = l.indexOf(":");
      return i > 0 ? { name: l.slice(0, i).trim(), address: l.slice(i + 1).trim() } : { name: l, address: "" };
    })
    .filter((p) => p.name && p.address)
    .slice(0, 10);
}

/** On only with two or more places. */
export const placesOn = (st: Record<string, unknown>) => parsePlaces(st.storagePlaces).length >= 2;

/** The route's start: the chosen place's address when places are on, else the stock address (today). */
export function routeStart(st: Record<string, unknown>, chosen?: string | null): { address: string | null; place: string | null } {
  const stock = String(st.stockAddress ?? "").trim() || null;
  if (!placesOn(st)) return { address: stock, place: null };
  const list = parsePlaces(st.storagePlaces);
  const p = list.find((x) => x.name.toLowerCase() === String(chosen ?? "").trim().toLowerCase()) ?? list[0];
  return { address: p.address, place: p.name };
}

/** Decided item A43: the route start time as "9:00 AM", or null when the field is empty or not a time. */
export function routeStartLabel(st: Record<string, unknown>): string | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(st.routeStartTime ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}
