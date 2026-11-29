import { describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 2:58 PM, V5: on Business hours & holidays, the calendar form kept every value from page
   load and sent them all back on Save, so a day just saved in the table on the same page (e.g. Jan 12 closed for a
   simcha) was erased when the Owner then ticked a calendar switch and saved. Now the form sends only what changed on it,
   and fields not edited on it follow the page's fresh values after a save. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner" }), requireAdmin: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { getSettings } from "@/lib/settings";
import { saveHolidayRowsAction } from "@/app/admin/(app)/holidays/actions";
import { saveCalendarSettingsAction } from "@/app/admin/(app)/settings/calendar-actions";
import { CALENDAR_KEYS, changedCalendarValues, refreshCalendarForm } from "@/app/admin/(app)/settings/calendar-keys";

describe("V5 calendar form and holidays table on one page", () => {
  it("table saves Jan 12 closed, then the form (loaded before) ticks Lag Ba'Omer: Jan 12 stays closed", async () => {
    const s0 = await getSettings();
    const loaded = Object.fromEntries(CALENDAR_KEYS.map((k) => [k, String(s0[k])]));
    expect((await saveHolidayRowsAction([{ date: "2027-01-12", choice: "closed", hours: "", note: "Family simcha" }])).ok).toBe(true);
    const edited = { ...loaded, closeLagBaomer: "yes" };
    const r = await saveCalendarSettingsAction(changedCalendarValues(loaded, edited));
    expect(r.ok).toBe(true);
    const s1 = await getSettings();
    expect(s1.closeLagBaomer).toBe("yes");
    expect(s1.calendarOverrides).toContain("2027-01-12 closed");
  });

  it("after the page reloads, a field not edited on the form shows the table's new value; an edited one keeps the edit", () => {
    const base = { calendarOverrides: "", closePurim: "yes" };
    const now = { calendarOverrides: "", closePurim: "no" };
    const fresh = { calendarOverrides: "2027-01-12 closed Family simcha", closePurim: "yes" };
    expect(refreshCalendarForm(base, now, fresh)).toEqual({ calendarOverrides: "2027-01-12 closed Family simcha", closePurim: "no" });
  });
});
