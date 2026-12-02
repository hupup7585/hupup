import { describe, expect, it, vi } from "vitest";

/* Item 43 (new plan, Abraham, Dec 2, 2026): the phone booking window (months or days ahead, earliest day, per category),
   editable in Admin. With nothing changed it is today's rule: up to 3 months ahead, from today (R5). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

import { getSettings } from "@/lib/settings";
import { lastPhoneDate } from "@/lib/ivr/parse";
import { phoneWindow, phoneWindowRule } from "@/lib/phone-booking-window";
import { saveBookingWindowAction, undoBookingWindowAction } from "@/app/admin/(app)/catalog/types/actions";

const base = { months: "3", days: "", earliest: "0", byCategory: {} };

describe("Item 43: the phone booking window", () => {
  it("with nothing changed is exactly today's rule", async () => {
    const st = (await getSettings()) as unknown as Record<string, unknown>;
    for (const today of ["2026-12-02", "2026-11-30", "2027-01-31"]) expect(phoneWindow(today, st)).toEqual({ first: today, last: lastPhoneDate(today) });
    expect(phoneWindow("2026-12-02", st, 7)).toEqual({ first: "2026-12-02", last: lastPhoneDate("2026-12-02") });
  });

  it("follows the general numbers, and a category's own numbers win", () => {
    const st = { phoneBookAheadMonths: "6", phoneBookAheadDays: "", phoneBookEarliestDays: "1", phoneBookWindowByCategory: JSON.stringify({ "4": { days: 30 }, "5": { earliest: 3 } }) };
    expect(phoneWindow("2026-12-02", st)).toEqual({ first: "2026-12-03", last: "2027-06-02" });
    expect(phoneWindow("2026-12-02", st, 4)).toEqual({ first: "2026-12-03", last: "2027-01-01" });
    expect(phoneWindow("2026-12-02", st, 5)).toEqual({ first: "2026-12-05", last: "2027-06-02" });
    expect(phoneWindow("2026-12-02", { ...st, phoneBookAheadDays: "10" })).toEqual({ first: "2026-12-03", last: "2026-12-12" });
    // garbage is ignored: today's rule
    expect(phoneWindowRule({ phoneBookAheadMonths: "99", phoneBookEarliestDays: "x", phoneBookWindowByCategory: "{bad" }, 4)).toEqual({ months: 3, days: null, earliest: 0 });
  });

  it("is saved by the Owner with checks, logged, and Undo the Last Change puts it back", async () => {
    expect((await saveBookingWindowAction({ ...base, months: "0" })).ok).toBe(false);
    expect((await saveBookingWindowAction({ ...base, days: "1000" })).ok).toBe(false);
    expect((await saveBookingWindowAction({ ...base, byCategory: { "4": { months: "50" } } })).ok).toBe(false);
    expect((await saveBookingWindowAction({ ...base, days: "20", earliest: "30" })).ok).toBe(false); // no day left to book
    expect((await saveBookingWindowAction({ ...base, byCategory: { "4": { days: "5", earliest: "10" } } })).ok).toBe(false);
    expect((await saveBookingWindowAction({ ...base, months: "4", byCategory: { "4": { days: "30" }, "5": { months: "", days: "", earliest: "" } } })).ok).toBe(true);
    let st = (await getSettings()) as unknown as Record<string, unknown>;
    expect(st.phoneBookAheadMonths).toBe("4");
    expect(JSON.parse(String(st.phoneBookWindowByCategory))).toEqual({ "4": { days: 30 } });
    expect((await saveBookingWindowAction({ ...base, months: "4", byCategory: { "4": { days: "30" } } })).message).toBe("No changes.");
    expect((await undoBookingWindowAction()).ok).toBe(true);
    st = (await getSettings()) as unknown as Record<string, unknown>;
    expect(JSON.parse(String(st.phoneBookWindowByCategory || "{}"))).toEqual({});
  });
});
