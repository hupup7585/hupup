import { householdName } from "@/lib/household-name";

/**
 * A caller's name last name first, like every other screen ("Gluck, Mordche"; Abraham, Dec 1, 2026, 4:51 PM ET): the
 * voicemail and missed-call alerts, the staff notes and the name read out in voicemail. A name saved as said on the
 * phone ("Mordche Gluck") becomes "Gluck, Mordche"; one already last name first (it has a comma, as the directory saves
 * it), a single word, or a name that starts with a title ("Mrs. Klein", "Rabbi Gluck") stays as it is. Same rule as
 * the directory's householdName().
 */
const TITLE = /^(mr|mrs|ms|miss|dr|rabbi|reb|rebbetzin)\.?$/i;
export function nameLastFirst(name: string | null | undefined): string {
  const n = (name ?? "").trim().replace(/\s+/g, " ");
  if (!n || n.includes(",")) return n;
  const parts = n.split(" ");
  if (parts.length < 2 || TITLE.test(parts[0])) return n;
  return householdName({ lastName: parts[parts.length - 1], firstName: parts.slice(0, -1).join(" ") });
}

/** A name first name first: "Gluck, Mordche" becomes "Mordche Gluck"; anything else stays as it is. */
export function nameFirstFirst(name: string | null | undefined): string {
  const n = (name ?? "").trim().replace(/\s+/g, " ");
  const m = /^([^,]+),\s*(.+)$/.exec(n);
  return m ? `${m[2].trim()} ${m[1].trim()}` : n;
}

/**
 * Decided item A47 (Abraham, Dec 1, 2026, 4:51 PM ET): last name first is the decision and the default. The listed
 * alternative, first name first, is an Owner switch (alertNamesFirstFirst, Off). It covers the same places: the
 * voicemail, missed-call and staff alerts, the staff notes and the name read out in voicemail.
 */
export function alertName(name: string | null | undefined, firstFirst: boolean): string {
  return firstFirst ? nameFirstFirst(name) : nameLastFirst(name);
}
export async function alertNamesFirstFirst(): Promise<boolean> {
  try {
    return ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).alertNamesFirstFirst === true;
  } catch {
    return false;
  }
}
/** The alert name with the Owner's choice applied. */
export async function nameForAlerts(name: string | null | undefined): Promise<string> {
  return alertName(name, await alertNamesFirstFirst());
}
