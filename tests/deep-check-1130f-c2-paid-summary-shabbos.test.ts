import { describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30 15:00 C2: the paid summary (/paid, confirmation text and email) said "Pickup: Saturday,
 * December 12, 9:00 AM" for a Friday rental on Chanukah (picked up after Shabbos), and a Saturday-night booking with no
 * saved time showed the morning window.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { getSettings } from "@/lib/settings";
import { paidSummary, paidSummaryText } from "@/lib/paid-summary";
import { mutzePickupTime } from "@/lib/pay-breakdown";

const day = (eventDate: string, pickupDate: string, deliveryTime: string | null = null) => ({
  order: { id: 1, eventDate, pickupDate, deliveryTime, deliveryAddress: "1 Main St, Monroe", paidCents: 10000, totalCents: 10000, subtotalCents: 10000, status: "CONFIRMED" },
  items: [{ qty: 1, name: "Soft Hop" }],
});

describe("C2: the paid summary never gives a Shabbos morning time", () => {
  it("a Friday Chanukah rental picked up Saturday night says the Mutze Shabbos pickup time", async () => {
    const s = await getSettings();
    const want = mutzePickupTime("2026-12-12", s as never);
    expect(want).toBeTruthy();
    const text = paidSummaryText(paidSummary("1001", [day("2026-12-11", "2026-12-12")], s as never));
    expect(text).not.toMatch(/Pickup: .*December 12.*9:00 AM/);
    expect(text).toContain(`, ${want}`);
  });
  it("a Saturday-night booking with no saved time says the Mutze Shabbos delivery time, not the morning", async () => {
    const s = await getSettings();
    const text = paidSummaryText(paidSummary("1001", [day("2026-12-12", "2026-12-13")], s as never));
    expect(text).not.toMatch(/Delivery: .*December 12.*9:00 AM/);
    expect(text).toMatch(/Delivery: .*December 12.*Mutze Shabbos/);
  });
  it("a weekday rental keeps 9:00 AM", async () => {
    const s = await getSettings();
    const text = paidSummaryText(paidSummary("1001", [day("2026-12-15", "2026-12-16")], s as never));
    expect(text).toMatch(/Pickup: .*December 16.*9:00 AM/);
  });
});
