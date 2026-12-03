/**
 * CR-7: the rentalBufferDays setting, read and checked (no database; safe for the settings list). See rental-buffers.ts.
 *
 * Format: a JSON object. A key is an item's product id ("12") or a whole category ("c:3" = category id 3); the value is
 * the number of cleaning or turnaround days after pickup (0 to 30). An item's own entry wins over its category's.
 * Example: {"12": 1, "c:3": 2}. Empty = no buffers.
 */
export type RentalBufferDays = { products: Map<number, number>; categories: Map<number, number> };

export const MAX_BUFFER_DAYS = 30;

const dayCount = (v: unknown) => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= MAX_BUFFER_DAYS ? n : null;
};
const parseKey = (k: string): { kind: "products" | "categories"; id: number } | null => {
  const m = /^\s*(c:)?(\d+)\s*$/i.exec(k);
  if (!m) return null;
  const id = Number(m[2]);
  return id > 0 ? { kind: m[1] ? "categories" : "products", id } : null;
};

/** Read the rentalBufferDays setting (a JSON string or an object). Bad entries are left out; never throws. */
export function parseRentalBufferDays(raw: unknown): RentalBufferDays {
  const out: RentalBufferDays = { products: new Map(), categories: new Map() };
  let obj: unknown = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return out;
    try {
      obj = JSON.parse(raw);
    } catch {
      return out;
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const key = parseKey(k);
    const n = dayCount(v);
    if (key && n !== null) out[key.kind].set(key.id, n); // 0 kept: an item's own 0 overrides its category
  }
  return out;
}

/** Admin check for the rentalBufferDays setting: null when fine, else what is wrong. */
export function rentalBufferDaysRule(v: string): string | null {
  if (!v.trim()) return null;
  const msg = `Empty, or a list like {"12": 1, "c:3": 2} (item number, or c: and a category number, then the days after pickup, 0 to ${MAX_BUFFER_DAYS}).`;
  try {
    const o = JSON.parse(v);
    if (!o || typeof o !== "object" || Array.isArray(o)) return msg;
    for (const [k, n] of Object.entries(o as Record<string, unknown>)) if (!parseKey(k) || dayCount(n) === null) return msg;
    return null;
  } catch {
    return msg;
  }
}

/** The buffer days of one item: its own entry, else its category's, else 0. */
export function bufferDaysOf(b: RentalBufferDays, productId: number, categoryId: number | null | undefined): number {
  return b.products.get(productId) ?? (categoryId ? b.categories.get(categoryId) : undefined) ?? 0;
}

/** Whether any item or category has at least one buffer day. */
export function anyBufferDays(b: RentalBufferDays): boolean {
  return [...b.products.values(), ...b.categories.values()].some((n) => n > 0);
}

/*
 * Main proof CR-B41 (Complete Rental p6 §5.1: "pre-event setup/travel buffers and post-event cleaning/recovery buffers,
 * globally and per order"). Setting rentalBufferBeforeDays: the days before the event a unit is held for setup or
 * travel. The same format as rentalBufferDays, plus "all" for every item: {"all": 1, "12": 0, "c:3": 2}. An item's own
 * entry wins over its category's, and its category's over "all". Read only while orderBuffersOn is on.
 */
export type BeforeBufferDays = RentalBufferDays & { all: number };

const noBefore = (): BeforeBufferDays => ({ products: new Map(), categories: new Map(), all: 0 });

/** Read the rentalBufferBeforeDays setting. Bad entries are left out; never throws. */
export function parseBeforeBufferDays(raw: unknown): BeforeBufferDays {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return noBefore();
    try {
      obj = JSON.parse(raw);
    } catch {
      return noBefore();
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return noBefore();
  const { all, ...rest } = obj as Record<string, unknown>;
  return { ...parseRentalBufferDays(rest), all: dayCount(all) ?? 0 };
}

/** Admin check for rentalBufferBeforeDays: null when fine, else what is wrong. */
export function beforeBufferDaysRule(v: string): string | null {
  if (!v.trim()) return null;
  const msg = `Empty, or a list like {"all": 1, "12": 0, "c:3": 2} (all for every item, an item number, or c: and a category number, then the days before the event, 0 to ${MAX_BUFFER_DAYS}).`;
  try {
    const o = JSON.parse(v);
    if (!o || typeof o !== "object" || Array.isArray(o)) return msg;
    for (const [k, n] of Object.entries(o as Record<string, unknown>)) if ((k !== "all" && !parseKey(k)) || dayCount(n) === null) return msg;
    return null;
  } catch {
    return msg;
  }
}

/** The days before the event for one item: its own entry, else its category's, else "all", else 0. */
export function beforeDaysOf(b: BeforeBufferDays, productId: number, categoryId: number | null | undefined): number {
  return b.products.get(productId) ?? (categoryId ? b.categories.get(categoryId) : undefined) ?? b.all;
}

/** One order's own buffer days, saved in its event details (null = not set for this order). */
export function orderBufferDays(eventDetails: unknown): { before: number | null; after: number | null } {
  const d = eventDetails && typeof eventDetails === "object" ? (eventDetails as Record<string, unknown>) : {};
  return { before: dayCount(d.bufferBeforeDays), after: dayCount(d.bufferAfterDays) };
}
