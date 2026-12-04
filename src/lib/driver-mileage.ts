import { and, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { checkVehicleList } from "@/lib/driver-mileage-rules";
export { checkVehicleList };

/**
 * Delivery idea #7 (Abraham's ideas list, approved Dec 4, 2026, 11:05 AM ET: "all options possible ... but turn off"):
 * miles per day for the books. Already built and kept as it is: the Books mileage log (Bookkeeping > Mileage, people
 * with Books access), its reports (cost per stop, vehicle cost per mile) and the mileage pay sheet (mileagePayOn). This
 * adds the driver's own entry on the Delivery screen, into that same log:
 * - driverMileageMode: "off" (today: no entry on the Delivery screen), "miles" (type the miles driven), or "odometer"
 *   (the start and end readings; the miles are worked out).
 * - driverMileageVehicles: the vehicles to choose from, one per line (empty: no vehicle asked).
 * - driverMileageDays: how many days back a driver may date a trip (0 = today only, 0 to 7; 1 to start).
 * Each entry is a new line in the log under the driver's name, purpose "Delivery", recorded in the Books history; a
 * mistake is corrected in Books (Reverse), never edited or deleted here. A locked month takes nothing new. Free.
 */
type St = Record<string, unknown>;
export type MileageMode = "off" | "miles" | "odometer";
export const MAX_TRIP_MILES = 2000;

export function driverMileageRules(st: St) {
  const m = String(st.driverMileageMode ?? "off");
  const days = Math.round(Number(st.driverMileageDays ?? 1));
  return {
    mode: (m === "miles" || m === "odometer" ? m : "off") as MileageMode,
    vehicles: [...new Set(String(st.driverMileageVehicles ?? "").split("\n").map((v) => v.trim()).filter(Boolean))].slice(0, 20),
    days: Number.isFinite(days) && days >= 0 && days <= 7 ? days : 1,
  };
}


const easternDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const dayBefore = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/** The miles from the form, in tenths, or the problem to show. Pure. */
export function tripTenths(mode: MileageMode, f: { miles?: string; start?: string; end?: string }): { tenths: number; note: string | null } | { error: string } {
  const num = (v: string | undefined) => (v !== undefined && /^\d{1,7}(\.\d)?$/.test(v.trim()) ? Number(v.trim()) : NaN);
  if (mode === "miles") {
    const m = num(f.miles);
    if (!(m > 0 && m < MAX_TRIP_MILES)) return { error: "Enter the miles driven (up to one decimal, like 42.5)." };
    return { tenths: Math.round(m * 10), note: null };
  }
  const a = num(f.start);
  const b = num(f.end);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return { error: "Enter the start and end odometer readings (up to one decimal)." };
  const m = Math.round((b - a) * 10) / 10;
  if (!(m > 0)) return { error: "The end reading must be more than the start reading." };
  if (m >= MAX_TRIP_MILES) return { error: `That is ${m} miles. Check the readings.` };
  return { tenths: Math.round(m * 10), note: `Odometer ${a} to ${b}` };
}

/** A driver's (or the office's) own trip from the Delivery screen, into the Books mileage log. */
export async function saveDriverMileage(input: { staff: { userId: number | null; name: string | null }; tripDate?: string; miles?: string; start?: string; end?: string; vehicle?: string; now?: Date }): Promise<{ ok: boolean; message: string }> {
  const now = input.now ?? new Date();
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as St;
  const r = driverMileageRules(st);
  if (r.mode === "off") return { ok: false, message: "Mileage on the Delivery screen is off (All Settings, Delivery)." };
  const today = easternDay(now);
  const tripDate = (input.tripDate ?? "").trim() || today;
  const allowed = Array.from({ length: r.days + 1 }, (_, i) => dayBefore(today, i));
  if (!allowed.includes(tripDate)) return { ok: false, message: r.days ? `Date the trip today or up to ${r.days} day${r.days === 1 ? "" : "s"} back.` : "Trips are dated today." };
  const t = tripTenths(r.mode, input);
  if ("error" in t) return { ok: false, message: t.error };
  const vehicle = (input.vehicle ?? "").trim();
  if (r.vehicles.length && !r.vehicles.includes(vehicle)) return { ok: false, message: "Choose the vehicle." };
  const name = (input.staff.name ?? "").trim() || (input.staff.userId ? `Staff ${input.staff.userId}` : "Staff");
  const { isLocked, bookAudit } = await import("@/lib/books");
  if (await isLocked(tripDate)) return { ok: false, message: `${tripDate.slice(0, 7)} is locked in Books. Ask the Owner.` };
  const [row] = await db
    .insert(schema.bookMileage)
    .values({ tripDate, vehicle: r.vehicles.length ? vehicle : null, driver: name, milesTenths: t.tenths, purpose: "Delivery", notes: t.note ? `${t.note} (Delivery screen)` : "Delivery screen", createdBy: input.staff.userId })
    .returning();
  await bookAudit(input.staff.userId, "mileage_added", "book_mileage", row.id, { ...row, from: "delivery screen" });
  return { ok: true, message: `Saved: ${t.tenths / 10} miles on ${tripDate}.` };
}

/** The miles this person logged on a day (for the Delivery screen): their trips dated that day, less any reversed in Books. */
export async function milesLogged(name: string | null, day: string): Promise<number> {
  if (!name?.trim()) return 0;
  const M = schema.bookMileage;
  const trips = await db.select({ id: M.id, tenths: M.milesTenths }).from(M).where(and(eq(M.driver, name.trim()), eq(M.tripDate, day), isNull(M.correctsId)));
  if (!trips.length) return 0;
  const fixed = new Set((await db.select({ c: M.correctsId }).from(M).where(inArray(M.correctsId, trips.map((t) => t.id)))).map((r) => r.c));
  return trips.filter((t) => !fixed.has(t.id)).reduce((a, t) => a + t.tenths, 0) / 10;
}
