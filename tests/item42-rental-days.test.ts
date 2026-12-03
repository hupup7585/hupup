import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Item 42 (new plan, Abraham, Dec 2, 2026): Delivery settings > Rental days. The delivery window and the pickup time
   are editable (blank = today's 9:00 AM – 12:00 PM and 9:00 AM); same-day reuse, the pickup rule per weekday and each
   item type's times are kept and marked "Needs Claude to Connect". With nothing changed nothing moves (R5). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

import { getSettings } from "@/lib/settings";
import { DELIVERY_WINDOW, PICKUP_BY, rentalTimes, sameDayReuse, validWindow } from "@/lib/rental-days";
import { saveRentalDaysAction, undoRentalDaysAction } from "@/app/admin/(app)/delivery-settings/area-actions";
import { paidSummary } from "@/lib/paid-summary";

const base = { window: "", pickupBy: "", reuse: true, pickupRules: {}, typeTimes: {} };
const st = async () => (await getSettings()) as unknown as Record<string, unknown>;

describe("Item 42: rental days", () => {
  it("with nothing changed uses today's times and same-day reuse", async () => {
    const s = await st();
    expect(rentalTimes(s)).toEqual({ window: DELIVERY_WINDOW, pickupBy: PICKUP_BY });
    expect(rentalTimes(undefined)).toEqual({ window: "9:00 AM – 12:00 PM", pickupBy: "9:00 AM" });
    expect(sameDayReuse(s)).toBe(true);
  });

  it("checks the times, saves, logs, and Undo the Last Change puts them back", async () => {
    expect(validWindow("8:30 AM - 11:00 AM")).toBe(true);
    expect((await saveRentalDaysAction({ ...base, window: "morning" })).ok).toBe(false);
    expect((await saveRentalDaysAction({ ...base, pickupBy: "25:00" })).ok).toBe(false);
    expect((await saveRentalDaysAction({ ...base, typeTimes: { paddle_boat: { pickupBy: "soon" } } })).ok).toBe(false);
    expect((await saveRentalDaysAction({ ...base, window: "8:30 AM - 11:00 AM", pickupBy: "10:00 AM", reuse: false, pickupRules: { Friday: "two_days", Monday: "next_open_day", Bad: "same_day" }, typeTimes: { paddle_boat: { pickupBy: "8:00 AM" } } })).ok).toBe(true);
    const s = await st();
    expect(rentalTimes(s)).toEqual({ window: "8:30 AM – 11:00 AM", pickupBy: "10:00 AM" });
    expect(rentalTimes(s, "paddle_boat")).toEqual({ window: "8:30 AM – 11:00 AM", pickupBy: "8:00 AM" });
    expect(sameDayReuse(s)).toBe(false);
    expect(JSON.parse(String(s.rentalPickupRules))).toEqual({ Friday: "two_days" });
    // the paid order summary shows the Owner's times
    const day = { order: { id: 1, status: "CONFIRMED", eventDate: "2026-12-08", pickupDate: "2026-12-09", deliveryTime: null, deliveryAddress: "1 Main St", paidCents: 100, totalCents: 100, subtotalCents: 100 }, items: [{ name: "Castle", qty: 1 }] };
    const sum = paidSummary("11001", [day as never], s);
    expect(sum.days[0]).toMatchObject({ deliveryTime: "8:30 AM – 11:00 AM", pickupTime: "10:00 AM" });
    // one undo puts back the whole save: today's values
    expect((await undoRentalDaysAction()).ok).toBe(true);
    expect(rentalTimes(await st())).toEqual({ window: DELIVERY_WINDOW, pickupBy: PICKUP_BY });
    expect(sameDayReuse(await st())).toBe(true);
  });

  it("the Admin screens read the times from the settings", () => {
    for (const f of ["src/app/admin/deliveries/page.tsx", "src/app/admin/(app)/calendar/page.tsx", "src/lib/paid-summary.ts"]) expect(readFileSync(f, "utf8")).toContain("rentalTimes(");
    expect(readFileSync("src/app/admin/(app)/delivery-settings/RentalDaysForm.tsx", "utf8")).toContain("Undo the Last Change");
  });
});

describe("item 42 audit (Dec 2, 2026): the delivery window runs forward", async () => {
  const { validWindow, rentalTimes } = await import("@/lib/rental-days");
  it("refuses a window that ends before it starts", () => {
    expect(validWindow("9:00 AM – 12:00 PM")).toBe(true);
    expect(validWindow("11:30 AM - 12:15 PM")).toBe(true);
    expect(validWindow("12:00 PM – 9:00 AM")).toBe(false);
    expect(validWindow("9:00 AM – 9:00 AM")).toBe(false);
    expect(validWindow("12:00 AM – 1:00 AM")).toBe(true);
    expect(rentalTimes({ rentalDeliveryWindow: "12:00 PM – 9:00 AM" }).window).toBe("9:00 AM – 12:00 PM");
  });
});
