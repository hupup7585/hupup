/**
 * CR-7: the rentalBufferDays setting, read and checked (no database; safe for the settings list). See rental-buffers.ts.
 *
 * Format: a JSON object. A key is an item's product id ("12") or a whole category ("c:3" = category id 3); the value is
 * the number of cleaning or turnaround days after pickup (0 to 30). An item's own entry wins over its category's.
 * Example: {"12": 1, "c:3": 2}. Empty = no buffers.
 *
 * Main proof 4 (Dec 3, 2026), checklist A256 and A258, same switch (rentalBuffersOn) and same list, nothing changes
 * unless these keys are written:
 *  - "*" = every item (A258, one buffer window on every order); an item's or its category's own entry wins over it.
 *  - "b:" in front of any key = days held BEFORE the delivery day (A256, preparation or transport), for example
 *    {"b:12": 1, "b:c:3": 1, "b:*": 1}. The same order of precedence: item, then category, then "b:*".
 */
export type BufferSide = { products: Map<number, number>; categories: Map<number, number>; all?: number };
export type RentalBufferDays = BufferSide & { before: BufferSide };

export const MAX_BUFFER_DAYS = 30;

const dayCount = (v: unknown) => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= MAX_BUFFER_DAYS ? n : null;
};
type Key = { before: boolean } & ({ kind: "products" | "categories"; id: number } | { kind: "all" });
const parseKey = (k: string): Key | null => {
  const m = /^\s*(b:)?(?:(\*)|(c:)?(\d+))\s*$/i.exec(k);
  if (!m) return null;
  const before = Boolean(m[1]);
  if (m[2]) return { before, kind: "all" };
  const id = Number(m[4]);
  return id > 0 ? { before, kind: m[3] ? "categories" : "products", id } : null;
};
const emptySide = (): BufferSide => ({ products: new Map(), categories: new Map() });

/** Read the rentalBufferDays setting (a JSON string or an object). Bad entries are left out; never throws. */
export function parseRentalBufferDays(raw: unknown): RentalBufferDays {
  const out: RentalBufferDays = { ...emptySide(), before: emptySide() };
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
    if (!key || n === null) continue;
    const side = key.before ? out.before : out;
    if (key.kind === "all") side.all = n;
    else side[key.kind].set(key.id, n); // 0 kept: an item's own 0 overrides its category
  }
  return out;
}

/** Admin check for the rentalBufferDays setting: null when fine, else what is wrong. */
export function rentalBufferDaysRule(v: string): string | null {
  if (!v.trim()) return null;
  const msg = `Empty, or a list like {"12": 1, "c:3": 2} (item number, or c: and a category number, or * for every item, then the days after pickup, 0 to ${MAX_BUFFER_DAYS}; b: in front for days before delivery).`;
  try {
    const o = JSON.parse(v);
    if (!o || typeof o !== "object" || Array.isArray(o)) return msg;
    for (const [k, n] of Object.entries(o as Record<string, unknown>)) if (!parseKey(k) || dayCount(n) === null) return msg;
    return null;
  } catch {
    return msg;
  }
}

const sideDays = (s: BufferSide, productId: number, categoryId: number | null | undefined): number =>
  s.products.get(productId) ?? (categoryId ? s.categories.get(categoryId) : undefined) ?? s.all ?? 0;

/** The buffer days after pickup of one item: its own entry, else its category's, else "*", else 0. */
export function bufferDaysOf(b: RentalBufferDays, productId: number, categoryId: number | null | undefined): number {
  return sideDays(b, productId, categoryId);
}

/** A256: the buffer days before delivery of one item: "b:" entries, in the same order (item, category, "b:*"). */
export function beforeDaysOf(b: RentalBufferDays, productId: number, categoryId: number | null | undefined): number {
  return b.before ? sideDays(b.before, productId, categoryId) : 0;
}

const anySide = (s: BufferSide | undefined) => !!s && ([...s.products.values(), ...s.categories.values()].some((n) => n > 0) || (s.all ?? 0) > 0);

/** Whether any item or category has at least one buffer day (after pickup or before delivery). */
export function anyBufferDays(b: RentalBufferDays): boolean {
  return anySide(b) || anySide(b.before);
}

/** A257 (orderBufferDaysOn): an order's own buffer days from its event details (0 when unset or not a whole number). */
export function orderBufferDays(eventDetails: unknown): { before: number; after: number } {
  const d = eventDetails && typeof eventDetails === "object" ? (eventDetails as Record<string, unknown>) : {};
  return { before: dayCount(d.bufferBeforeDays) ?? 0, after: dayCount(d.bufferAfterDays) ?? 0 };
}
