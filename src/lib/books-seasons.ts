import { AV, ELUL, NISAN, SIVAN, TAMUZ, TISHREI, KISLEV, TEVES, ADAR, ADAR2, IYAR, hebrewFromISO, isLeapYear } from "@/lib/hup-calendar/hebrew-date";

/**
 * Books Spec P4-14 (Abraham, Dec 3, 2026): a season label from the Jewish calendar for reports, by the event date.
 * Books Options, "Income by Season": "" (today) not shown; "on": Bookkeeping, Reports shows rental income (before
 * sales tax, less refunds) by season for the dates chosen. The seasons, first match wins:
 *  Chol Hamoed Sukkos (Tishrei 17 to 21), Chol Hamoed Pesach (Nisan 17 to 20), Chanukah (Kislev 25 to Teves 2 or 3),
 *  Purim (Adar 14 and 15, Adar II in a leap year), Lag Baomer (Iyar 18), Sefirah (Nisan 16 to Sivan 5), the Three
 *  Weeks (Tammuz 17 to Av 9), Bein Hazmanim (Av 10 to Av 30), Elul, then Summer (June to August) or Winter.
 */
export const SEASONS = ["Chol Hamoed Sukkos", "Chol Hamoed Pesach", "Chanukah", "Purim", "Lag Baomer", "Sefirah", "Three Weeks", "Bein Hazmanim", "Elul", "Summer", "Winter"] as const;
export type Season = (typeof SEASONS)[number];

export function seasonOf(iso: string): Season {
  const h = hebrewFromISO(iso);
  const purimMonth = isLeapYear(h.year) ? ADAR2 : ADAR;
  if (h.month === TISHREI && h.day >= 17 && h.day <= 21) return "Chol Hamoed Sukkos";
  if (h.month === NISAN && h.day >= 17 && h.day <= 20) return "Chol Hamoed Pesach";
  if ((h.month === KISLEV && h.day >= 25) || (h.month === TEVES && h.day <= 3 && chanukahDay(iso))) return "Chanukah";
  if (h.month === purimMonth && (h.day === 14 || h.day === 15)) return "Purim";
  if (h.month === IYAR && h.day === 18) return "Lag Baomer";
  if ((h.month === NISAN && h.day >= 16) || h.month === IYAR || (h.month === SIVAN && h.day <= 5)) return "Sefirah";
  if ((h.month === TAMUZ && h.day >= 17) || (h.month === AV && h.day <= 9)) return "Three Weeks";
  if (h.month === AV) return "Bein Hazmanim";
  if (h.month === ELUL) return "Elul";
  const m = Number(iso.slice(5, 7));
  return m >= 6 && m <= 8 ? "Summer" : "Winter";
}

/** Chanukah is 8 days from Kislev 25: it ends Teves 2, or Teves 3 when Kislev has 29 days. */
function chanukahDay(iso: string): boolean {
  const back = (n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  for (let n = 1; n <= 8; n++) {
    const h = hebrewFromISO(back(n));
    if (h.month === KISLEV && h.day === 25) return n <= 7;
  }
  return false;
}

export async function seasonsOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksSeasonReport")) === "on";
}

/** Rental income before sales tax, less refunds, by the season of the booking's event date (or the entry date). */
export async function incomeBySeason(from: string, to: string) {
  const { entriesBetween } = await import("@/lib/books-reports");
  const { db, schema } = await import("@/lib/db");
  const { inArray } = await import("drizzle-orm");
  const entries = (await entriesBetween(from, to)).filter((e) => ["income", "deposit", "cancellation_fee", "refund"].includes(e.kind));
  const ids = [...new Set(entries.map((e) => e.orderId).filter((x): x is number => x != null))];
  const events = new Map(ids.length ? (await db.select({ id: schema.orders.id, d: schema.orders.eventDate }).from(schema.orders).where(inArray(schema.orders.id, ids))).map((o) => [o.id, o.d]) : []);
  const by = new Map<Season, { season: Season; cents: number; bookings: Set<number> }>();
  for (const e of entries) {
    const s = seasonOf((e.orderId != null ? events.get(e.orderId) : null) ?? e.entryDate);
    const r = by.get(s) ?? { season: s, cents: 0, bookings: new Set<number>() };
    r.cents += (e.kind === "refund" ? -1 : 1) * (e.amountCents - e.taxCents - (e.tipCents ?? 0));
    if (e.orderId != null && e.kind !== "refund") r.bookings.add(e.orderId);
    by.set(s, r);
  }
  return SEASONS.filter((s) => by.has(s)).map((s) => ({ season: s, cents: by.get(s)!.cents, bookings: by.get(s)!.bookings.size }));
}
