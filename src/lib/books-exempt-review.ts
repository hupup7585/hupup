import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { localISO } from "@/lib/jewish-calendar";
import { orderNumber } from "@/lib/order-number"; // the order number staff see (display only; the id is unchanged)

/**
 * Books Spec P2-27 (Abraham, Dec 3, 2026): an alert when a tax exempt booking's certificate is missing or older than
 * the years the accountant gives. Books Options, "Exempt Certificate Check": empty (today) no alert; a number of years
 * (1 to 10): Bookkeeping, Overview reminds about tax exempt bookings in the next 30 days whose certificate is missing
 * or older than that. Nothing is changed: the booking stays tax exempt until a person decides.
 */
export function parseYears(v: unknown): number | null {
  const s = String(v ?? "").trim();
  if (!/^\d{1,2}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= 10 ? n : null;
}

export async function reviewYears(): Promise<number | null> {
  return parseYears(await (await import("@/lib/books-options")).booksOptionNow("booksExemptReview"));
}

const addYears = (d: Date, y: number) => new Date(Date.UTC(d.getUTCFullYear() + y, d.getUTCMonth(), d.getUTCDate()));

export async function exemptReminders(today: string, daysAhead?: number): Promise<{ due: string; label: string; overdue: boolean }[]> {
  const years = await reviewYears();
  if (!years) return [];
  // how far ahead to look: Books Options, empty = 30 days (rule R2)
  const days = daysAhead ?? (await import("@/lib/books-list-parse")).parseDays(await (await import("@/lib/books-options")).booksOptionNow("booksExemptRemindDays"), 1, 120).days ?? 30;
  const { addDaysISO } = await import("@/lib/jewish-calendar");
  const orders = await db
    .select({ id: schema.orders.id, eventDate: schema.orders.eventDate, fileId: schema.orders.exemptFileId, status: schema.orders.status })
    .from(schema.orders)
    .where(and(eq(schema.orders.taxExempt, true), gte(schema.orders.eventDate, today), lte(schema.orders.eventDate, addDaysISO(today, days))));
  const live = orders.filter((o) => o.status !== "CANCELLED");
  const ids = live.map((o) => o.fileId).filter((x): x is number => x != null);
  const files = new Map(ids.length ? (await db.select({ id: schema.bookFiles.id, at: schema.bookFiles.createdAt }).from(schema.bookFiles).where(inArray(schema.bookFiles.id, ids))).map((f) => [f.id, f.at]) : []);
  const todayDate = new Date(`${today}T12:00:00Z`);
  const out: { due: string; label: string; overdue: boolean }[] = [];
  for (const o of live) {
    const at = o.fileId != null ? files.get(o.fileId) : undefined;
    if (!at) out.push({ due: o.eventDate, label: `Order ${orderNumber(o.id)} is tax exempt with no certificate on file`, overdue: false });
    else if (addYears(at, years) <= todayDate) out.push({ due: o.eventDate, label: `Order ${orderNumber(o.id)}: exempt certificate on file since ${localISO(at)}, over ${years} ${years === 1 ? "year" : "years"} old; check it is still good`, overdue: false });
  }
  return out;
}
