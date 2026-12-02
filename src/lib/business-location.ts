/**
 * The one location for zmanim (Books item 55, Abraham, Dec 2, 2026: "one location field used everywhere"). Admin's
 * Business hours & holidays saves it (calendarLatitude / calendarLongitude, in Orange County, New York); every zmanim
 * time reads it from here: Shabbos and Yom Tov closing and reopening, Mutze Shabbos delivery, the Yiddish day names
 * and the Hebrew date after nightfall. The value below is only the starting value (Monroe / Kiryas Joel), written in
 * this one place. getSettings() passes the saved location here each time settings load.
 */
export const DEFAULT_LOCATION = { latitude: 41.3407, longitude: -74.1679 } as const;

export type Place = { latitude: number; longitude: number };

let current: Place = { ...DEFAULT_LOCATION };

/** A saved latitude and longitude, or the starting value when either is missing or not a number. */
export function placeFrom(s: { calendarLatitude?: unknown; calendarLongitude?: unknown } | null | undefined): Place {
  const lat = Number(s?.calendarLatitude);
  const lon = Number(s?.calendarLongitude);
  if (s?.calendarLatitude == null || s?.calendarLongitude == null || s.calendarLatitude === "" || s.calendarLongitude === "" || !Number.isFinite(lat) || !Number.isFinite(lon)) return { ...DEFAULT_LOCATION };
  return { latitude: lat, longitude: lon };
}

/** Called by getSettings() with the saved settings. */
export function rememberLocation(s: { calendarLatitude?: unknown; calendarLongitude?: unknown }) {
  current = placeFrom(s);
}

/** The business's location for code that has no settings at hand (the last one loaded; the starting value before). */
export function businessLocation(): Place {
  return { ...current };
}
