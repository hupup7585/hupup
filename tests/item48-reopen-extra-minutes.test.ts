import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Item 48 (new plan, Abraham, Dec 2, 2026): the extra minutes after reopening (2) are editable; closing stays locked.
   With nothing changed, everything opens 2 minutes after the reopen time exactly as before (R5). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

import { SHABBES_EXTRA_MINUTES, bookingLock, calendarDefaults, openNow, reopenExtraMinutes } from "@/lib/jewish-calendar";
import { getSettings } from "@/lib/settings";
import { saveCalendarSettingsAction, undoCalendarSettingsAction } from "@/app/admin/(app)/settings/calendar-actions";
import { closingEnd } from "@/lib/closing-line";

const min = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
let candles: Date;
beforeAll(() => {
  let t = new Date("2026-12-04T19:00:00Z");
  while (!bookingLock(t).locked) t = min(t, 1);
  candles = t;
});

describe("Item 48: extra minutes after reopening", () => {
  it("starts at 2, today's rule", () => {
    expect(SHABBES_EXTRA_MINUTES).toBe(2);
    expect(calendarDefaults().reopenExtraMinutes).toBe("2");
    expect(reopenExtraMinutes(calendarDefaults())).toBe(2);
    expect(reopenExtraMinutes(undefined)).toBe(2);
    expect(reopenExtraMinutes({ reopenExtraMinutes: "nonsense" })).toBe(2);
    expect(reopenExtraMinutes({ reopenExtraMinutes: "99" })).toBe(30);
  });

  it("moves the reopen moment by the minutes chosen; closing does not move", () => {
    const base = calendarDefaults();
    const two = bookingLock(min(candles, 60), base).opensAt!;
    const five = bookingLock(min(candles, 60), { ...base, reopenExtraMinutes: "5" }).opensAt!;
    const zero = bookingLock(min(candles, 60), { ...base, reopenExtraMinutes: "0" }).opensAt!;
    expect(five.getTime() - two.getTime()).toBe(3 * 60_000);
    expect(two.getTime() - zero.getTime()).toBe(2 * 60_000);
    // closing (candle lighting) is the same
    expect(bookingLock(min(candles, -1), { ...base, reopenExtraMinutes: "10" }).locked).toBe(false);
    expect(bookingLock(candles, { ...base, reopenExtraMinutes: "10" }).locked).toBe(true);
    // the hotline greeting follows the same minutes
    expect(openNow(min(two, 1), { ...base, reopenExtraMinutes: "5" }).open).toBe(false);
    expect(openNow(min(five, 0), { ...base, reopenExtraMinutes: "5" }).open).toBe(true);
    // the closing line works back from the reopen moment with the same minutes (its zman does not move)
    const st = { ...base, closingLinkOpenAfterMinutes: "1" } as never;
    const st5 = { ...base, reopenExtraMinutes: "5", closingLinkOpenAfterMinutes: "1" } as never;
    expect(closingEnd(five, st5, 10).zman).toEqual(closingEnd(two, st, 10).zman);
  });

  it("is saved from the calendar settings (0 to 30 only), and Undo the Last Change puts it back", async () => {
    expect((await saveCalendarSettingsAction({ reopenExtraMinutes: "45" })).ok).toBe(false);
    expect((await saveCalendarSettingsAction({ reopenExtraMinutes: "1.5" })).ok).toBe(false);
    expect((await saveCalendarSettingsAction({ reopenExtraMinutes: "5" })).ok).toBe(true);
    expect((await getSettings()).reopenExtraMinutes).toBe("5");
    expect((await undoCalendarSettingsAction()).ok).toBe(true);
    expect((await getSettings()).reopenExtraMinutes).toBe("2");
  });

  it("the form shows the field and the undo button", () => {
    const f = readFileSync("src/app/admin/(app)/settings/CalendarSettingsForm.tsx", "utf8");
    expect(f).toContain("Extra Minutes After Reopening");
    expect(f).toContain("data-undo-calendar");
  });
});
