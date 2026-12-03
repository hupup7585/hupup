"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { formatOverrides, isShabbosOrYomTov, parseDayExtras, parseOverrides, type DayExtra, type DayOverride } from "@/lib/jewish-calendar";
import { LINE_IDS } from "@/lib/hours-schedule";
import { rowFor, type HolidayRow } from "./data";
import { normalizeHours } from "./hours";

export type RowInput = { date: string; choice: "default" | "open" | "closed"; hours: string; note: string; name?: string; lines?: string[] };

/** Owner: save the listed days. "Default" removes the Owner's entry; Open/Closed (with optional hours and notes) wins. */
export async function saveHolidayRowsAction(rows: RowInput[], allowContraction = false): Promise<{ ok: boolean; message: string }> {
  const owner = await requireOwner("/admin/holidays");
  // Deep check Dec 2 item 21: a day's own name is spoken on the phone: no contractions (tick = an approved exception)
  const { contractionGate } = await import("@/lib/no-contractions");
  const refused = await contractionGate(rows.slice(0, 500).map((r) => r.name), { exception: allowContraction, userId: owner.userId ?? null, entityType: "settings", entityId: "calendar_day_names" });
  if (refused) return { ok: false, message: refused };
  const settings = await getSettings();
  const map = parseOverrides(settings.calendarOverrides);
  const extras = parseDayExtras(settings.calendarDayExtras);
  for (const r of rows.slice(0, 500)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return { ok: false, message: `Check the date "${r.date}".` };
    const note = (r.note || "").replace(/\s+/g, " ").trim().slice(0, 120);
    // Books item 54: the day's own name and the lines its entry is for (none ticked = every line and bookings)
    const name = (r.name || "").replace(/\s+/g, " ").trim().slice(0, 80);
    const lines = [...new Set(r.lines ?? [])];
    if (lines.some((l) => !(LINE_IDS as readonly string[]).includes(l))) return { ok: false, message: `${r.date}: check the lines.` };
    if (lines.length && r.choice === "default") return { ok: false, message: `${r.date}: choose Open or Closed for the lines you ticked.` };
    const extra: DayExtra = { ...(name ? { name } : {}), ...(lines.length && lines.length < LINE_IDS.length ? { lines } : {}) };
    if (Object.keys(extra).length) extras[r.date] = extra;
    else delete extras[r.date];
    if (r.choice === "default") {
      if (note) return { ok: false, message: `${r.date}: choose Open or Closed to keep a note.` };
      map.delete(r.date);
      continue;
    }
    // Extra check N1: Shabbes and Yom Tov always stay closed (Hark C1); an Open entry there would not take effect
    if (r.choice === "open" && isShabbosOrYomTov(r.date)) return { ok: false, message: `${r.date} is Shabbos or Yom Tov: it always stays closed. Choose Default or Closed.` };
    let hours: string | null = null;
    if (r.choice === "open" && r.hours.trim()) {
      hours = normalizeHours(r.hours);
      if (!hours) return { ok: false, message: `${r.date}: hours should look like 10:30 AM - 10:30 PM (ending the same day).` };
    }
    const entry: DayOverride = { open: r.choice === "open", hours, note };
    map.set(r.date, entry);
  }
  const text = formatOverrides(map);
  const extrasText = JSON.stringify(Object.fromEntries(Object.entries(extras).sort(([x], [y]) => x.localeCompare(y))));
  await saveSetting("calendarOverrides", text, owner.userId);
  await saveSetting("calendarDayExtras", extrasText, owner.userId);
  await db.insert(schema.auditLog).values({
    userId: owner.userId,
    action: "settings.holiday_days_updated",
    entityType: "settings",
    entityId: "calendar_overrides",
    before: { calendarOverrides: settings.calendarOverrides, calendarDayExtras: settings.calendarDayExtras },
    after: { calendarOverrides: text, calendarDayExtras: extrasText },
  });
  revalidatePath("/admin/holidays");
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Saved. The phone system uses these right away." };
}

/** Owner: details for a day he wants to add to the list. */
export async function dayRowAction(date: string): Promise<HolidayRow | null> {
  await requireOwner("/admin/holidays");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return rowFor(date, await getSettings());
}

/** Undo the last change (R6): the last save of this page's days, names and lines, or of the calendar settings below. */
export async function undoHolidaysAction(): Promise<{ ok: boolean; message: string }> {
  const owner = await requireOwner("/admin/holidays");
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const { CALENDAR_KEYS } = await import("../settings/calendar-keys");
  const r = await undoLastSettingsChange([...new Set([...CALENDAR_KEYS, "calendarDayExtras" as const])], owner.userId, "Business hours & holidays");
  revalidatePath("/admin/holidays");
  revalidatePath("/admin", "layout");
  if (r.restored.length) return { ok: true, message: "The last change is undone. Refresh the page to see it." };
  return { ok: false, message: r.skipped.length ? "Those settings were changed again since. Nothing changed." : "Nothing has been changed here yet." };
}
