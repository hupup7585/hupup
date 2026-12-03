import { addDays, isValidISO } from "@/lib/dates";

/**
 * New plan WF-8-5 (Dec 3, 2026): the office sets the order of a day's delivery and pickup stops by hand (Up and Down
 * on Deliveries). Saved per day in the setting deliveryStopOrder as {"2027-05-12": ["12-delivery", "9-pickup"]}; the
 * navigation links follow it. Behind stopOrderOn (default Off = the order by time, as today). A stop not in the saved
 * list keeps its place by time after the ones that were moved. Days more than 14 days back are dropped when saving.
 */
export const stopOrderOn = (s: Record<string, unknown>) => s.stopOrderOn === true;
export type StopOrder = Record<string, string[]>;
const KEY = /^\d{1,9}-(delivery|pickup)$/;

export function parseStopOrder(raw: unknown): StopOrder {
  let o: unknown = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return {};
    try {
      o = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!o || typeof o !== "object" || Array.isArray(o)) return {};
  const out: StopOrder = {};
  for (const [day, list] of Object.entries(o as Record<string, unknown>)) {
    if (!isValidISO(day) || !Array.isArray(list)) continue;
    const keys = [...new Set(list.filter((k): k is string => typeof k === "string" && KEY.test(k)))];
    if (keys.length) out[day] = keys;
  }
  return out;
}

export function stopOrderRule(v: string): string | null {
  if (!v.trim()) return null;
  try {
    JSON.parse(v);
  } catch {
    return 'Empty, or a list like {"2027-05-12": ["12-delivery", "9-pickup"]} (set on Deliveries with Up and Down).';
  }
  return null;
}

/** The stops in the saved order for the day (stable: unsaved ones keep their order by time, after the saved ones). */
export function applyStopOrder<T>(stops: T[], keyOf: (s: T) => string, saved: string[] | undefined): T[] {
  if (!saved?.length) return stops;
  const at = new Map(saved.map((k, i) => [k, i]));
  return stops
    .map((s, i) => ({ s, i, p: at.get(keyOf(s)) ?? Number.MAX_SAFE_INTEGER }))
    .sort((a, b) => a.p - b.p || a.i - b.i)
    .map((x) => x.s);
}

/** The saved text after moving one stop up or down in the order shown (shown = every stop key of the day, as shown). */
export function moveStop(saved: unknown, day: string, shown: string[], key: string, dir: "up" | "down", today: string): string {
  const all = parseStopOrder(saved);
  // Audit (Dec 3, 2026): start from the saved order (a page opened earlier may show an older one), then the shown stops
  // not saved yet in the order shown, so a move made meanwhile by someone else is kept.
  const fresh = shown.filter((k) => KEY.test(k));
  const list = [...(all[day] ?? []).filter((k) => fresh.includes(k)), ...fresh.filter((k) => !(all[day] ?? []).includes(k))];
  const i = list.indexOf(key);
  if (i >= 0) {
    const j = dir === "up" ? i - 1 : i + 1;
    if (j >= 0 && j < list.length) [list[i], list[j]] = [list[j], list[i]];
  }
  all[day] = list;
  const oldest = addDays(today, -14);
  for (const d of Object.keys(all)) if (d < oldest || !all[d].length) delete all[d];
  return Object.keys(all).length ? JSON.stringify(Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)))) : "";
}
