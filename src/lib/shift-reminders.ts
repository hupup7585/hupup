/**
 * A47 (msg-other, Dec 3, 2026): a reminder text to each driver and helper the evening before a day they have stops:
 * how many deliveries and pickups, and the first delivery time. Staff only (never a customer). Behind the Owner's
 * switch shiftRemindersOn (Off by default) because every text costs money (about $0.0083 to $0.0113 a segment).
 * Goes in the first job run at or after shiftReminderHour (New York time, default 18 = 6 PM), once per person per day;
 * a text that fails is tried again in the next run. The usual text rules (Shabbos and Yom Tov hold) still apply.
 */
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { TZ, addDays, todayISO } from "@/lib/dates";
import { getSettings } from "@/lib/settings";

export type Shift = { userId: number; deliveries: number; pickups: number; firstTime: string | null };
const ACTIVE = ["CONFIRMED", "DELIVERED"];

export function hourOf(v: unknown): number {
  const n = Number(String(v ?? "").trim());
  return Number.isInteger(n) && n >= 0 && n <= 23 ? n : 18;
}

const nyHour = (now: Date) => Number(new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }).format(now));

/** Audit (Dec 3, 2026): delivery time is typed by staff ("10:00", "9:00 AM", "2pm"), so it is compared as minutes of
 * the day, not as text ("10:00 AM" sorted before "9:00 AM"). A time that cannot be read sorts last. */
export function minutesOf(t: string | null | undefined): number {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?\s*m?\.?\s*$/i.exec(String(t ?? ""));
  if (!m) return 24 * 60;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  const ap = m[3]?.toLowerCase();
  if (h > 23 || min > 59 || (ap && (h < 1 || h > 12))) return 24 * 60;
  if (ap === "p" && h < 12) h += 12;
  if (ap === "a" && h === 12) h = 0;
  return h * 60 + min;
}

/** Who works on this day: drivers and helpers of the deliveries and pickups, with counts and the first delivery time. */
export async function shiftsOn(day: string): Promise<Shift[]> {
  const o = schema.orders;
  const rows = await db
    .select({ eventDate: o.eventDate, pickupDate: o.pickupDate, deliveryTime: o.deliveryTime, dd: o.deliveryDriverId, pd: o.pickupDriverId, dh: o.deliveryHelperId, ph: o.pickupHelperId })
    .from(o)
    .where(and(inArray(o.status, ACTIVE as never[]), or(eq(o.eventDate, day), eq(o.pickupDate, day))));
  const m = new Map<number, Shift>();
  const add = (id: number | null, kind: "deliveries" | "pickups", time: string | null) => {
    if (!id) return;
    const s = m.get(id) ?? { userId: id, deliveries: 0, pickups: 0, firstTime: null };
    s[kind]++;
    if (kind === "deliveries" && time?.trim() && (!s.firstTime || minutesOf(time) < minutesOf(s.firstTime))) s.firstTime = time.trim();
    m.set(id, s);
  };
  for (const r of rows) {
    if (r.eventDate === day) for (const id of new Set([r.dd, r.dh])) add(id, "deliveries", r.deliveryTime);
    if (r.pickupDate === day) for (const id of new Set([r.pd, r.ph])) add(id, "pickups", null);
  }
  return [...m.values()];
}

/** The staff text (staff words, plain). */
export function shiftText(name: string, day: string, s: Shift): string {
  const d = new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  const parts = [s.deliveries ? `${s.deliveries} deliver${s.deliveries === 1 ? "y" : "ies"}` : "", s.pickups ? `${s.pickups} pickup${s.pickups === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ");
  return `Hup Up Attractions: hi ${name.split(" ")[0]}, reminder for tomorrow, ${d}: ${parts}.${s.firstTime ? ` First delivery ${s.firstTime}.` : ""} Your stops are in Admin > Deliveries.`;
}

/** The job: Off = nothing. Before the hour = nothing. Then one text per person for tomorrow. */
export async function runShiftReminders(now = new Date()): Promise<{ sent: number; failed: number } | null> {
  const st = (await getSettings()) as { shiftRemindersOn?: boolean; shiftReminderHour?: string };
  if (st.shiftRemindersOn !== true) return null;
  if (nyHour(now) < hourOf(st.shiftReminderHour)) return { sent: 0, failed: 0 };
  const day = addDays(todayISO(now), 1);
  const shifts = await shiftsOn(day);
  if (!shifts.length) return { sent: 0, failed: 0 };
  const people = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name, phone: schema.adminUsers.phone, active: schema.adminUsers.active }).from(schema.adminUsers).where(inArray(schema.adminUsers.id, shifts.map((s) => s.userId)));
  const { sendSms } = await import("@/lib/notify");
  let sent = 0;
  let failed = 0;
  for (const s of shifts) {
    const p = people.find((x) => x.id === s.userId);
    if (!p?.active || !p.phone) continue;
    const key = `shift_reminder:${day}:${p.id}`;
    const claimed = await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${key}, to_jsonb(${now.toISOString()}::text), now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now() WHERE app_settings.value = to_jsonb('failed'::text) RETURNING key`);
    if (!claimed.rows.length) continue;
    const r = await sendSms(p.phone, shiftText(p.name, day, s), { kind: "system", event: "shift_reminder", userId: p.id }).catch(() => ({ sent: false }));
    if (r.sent) sent++;
    else {
      failed++;
      await db.execute(sql`UPDATE app_settings SET value = to_jsonb('failed'::text), updated_at = now() WHERE key = ${key}`);
    }
  }
  return { sent, failed };
}
