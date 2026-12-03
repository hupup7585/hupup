import { isValidISO, todayISO } from "@/lib/dates";

/**
 * New plan, document difference 3 (WF p4: availability only if approved and labelled informational; D1 #639; C p2
 * "subject to staff confirmation"), built as a switch (Abraham, Dec 3, 2026, 1:39 PM). CONFLICT with today: the website
 * never shows availability (and Part 0: no online self-service booking). Today stays the default: Off.
 *
 * On: each item page has a "check a date" box. It answers only "likely free" or "likely booked" for that date, never a
 * number, never who booked it, and always says the team confirms by phone. Nothing is held or booked. It uses the same
 * check New Booking uses (stock groups, buffers, packages, accessories). Dates from today up to a year ahead only.
 * Its words are new customer words: DRAFT until Abraham approves them ("siteAvailabilityWords"); without them the box
 * never shows on the live site.
 */
export type AvailWords = { label: string; button: string; free: string; booked: string; note: string; badDate: string };
export const DRAFT_AVAIL_WORDS: AvailWords = {
  label: "Check a date",
  button: "Check",
  free: "This rental looks free on that date.",
  booked: "This rental looks booked on that date. Please call us: we may have another option.",
  note: "This is only a guide, not a booking. Our team confirms every date by phone.",
  badDate: "Please pick a date from today up to a year ahead.",
};
export const AVAIL_WORD_NAMES = Object.keys(DRAFT_AVAIL_WORDS) as (keyof AvailWords)[];

const on = (v: unknown) => v === true || v === "true" || v === "on";

export function parseAvailWords(text: unknown): Partial<AvailWords> {
  const out: Partial<AvailWords> = {};
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (m && (AVAIL_WORD_NAMES as string[]).includes(m[1])) out[m[1] as keyof AvailWords] = m[2];
  }
  return out;
}
export function checkAvailWords(text: string): string | null {
  const t = String(text ?? "").trim();
  if (!t) return null;
  if (/[<>]/.test(t)) return "Plain words only: no < or > signs.";
  for (const line of t.replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.*)$/.exec(line);
    if (!m || !(AVAIL_WORD_NAMES as string[]).includes(m[1])) return `Write one "name: words" per line. Names: ${AVAIL_WORD_NAMES.join(", ")}.`;
    if (!m[2].trim() || m[2].length > 200) return `"${m[1]}": 1 to 200 characters.`;
  }
  return null;
}

/** The box's words while it may show; null = Off, or (live site) not every line is the Owner's. */
export function availabilityInfo(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): AvailWords | null {
  if (!on(s.siteAvailabilityInfoOn)) return null;
  const own = parseAvailWords(s.siteAvailabilityWords);
  if (env.VERCEL_ENV === "production" && AVAIL_WORD_NAMES.some((k) => !own[k])) return null;
  return { ...DRAFT_AVAIL_WORDS, ...own };
}

/** A date the box answers for: today up to 365 days ahead (New York), else null. */
export function availDate(v: unknown, now = new Date()): string | null {
  const d = String(Array.isArray(v) ? v[0] : (v ?? "")).trim();
  if (!isValidISO(d)) return null;
  const today = todayISO(now);
  const last = todayISO(new Date(now.getTime() + 365 * 86_400_000));
  return d >= today && d <= last ? d : null;
}

/** "free" or "booked" for one item on one date (never a number). Any error = "booked", so it never promises. */
export async function availabilityFor(productId: number, date: string): Promise<"free" | "booked"> {
  try {
    const { db, schema } = await import("@/lib/db");
    const { eq } = await import("drizzle-orm");
    const [p] = await db.select({ quantity: schema.products.quantity }).from(schema.products).where(eq(schema.products.id, productId)).limit(1);
    if (!p) return "booked";
    const { checkBookable } = await import("@/lib/services/availability"); // via the service layer (Main WF-1)
    return (await checkBookable(productId, p.quantity, date)) >= 1 ? "free" : "booked";
  } catch {
    return "booked";
  }
}
