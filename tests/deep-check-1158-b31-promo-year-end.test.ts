import { describe, expect, it, vi } from "vitest";
/*
 * Deep check Nov 30 11:58 B31 (texts; unclaimed, claimed by claude/bold-ride-b340xq): Z20 counts a promotion in the year
 * it goes out, but the count had no end, so a promotion written Dec 31 and held for the morning (Jan 1) counted in BOTH
 * years: on Dec 31 it already used up one of that year's 5. Now each year counts only its own. In-memory database.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { db, schema } from "@/lib/db";
import { checkEligibility, promosThisYear } from "@/lib/sms";

const promo = (phone: string, createdAt: string, sendAfter: string | null, status = "sent") =>
  db.insert(schema.messages).values({ direction: "out", kind: "marketing", contactPhone: phone, toNumber: phone, body: "promo", status, createdAt: new Date(createdAt), sendAfter: sendAfter ? new Date(sendAfter) : null } as never);

describe("B31: a promotion held from Dec 31 to Jan 1 counts in one year only", () => {
  it("on Dec 31 it is not counted; on Jan 2 it is", async () => {
    const phone = "+18455550931";
    await promo(phone, "2027-01-01T02:30:00Z", "2027-01-01T14:00:00Z", "queued"); // Dec 31, 9:30 PM ET, held to Jan 1, 9 AM
    expect(await promosThisYear(phone, new Date("2027-01-01T03:00:00Z"))).toBe(0); // Dec 31, 10 PM ET
    expect(await promosThisYear(phone, new Date("2027-01-02T17:00:00Z"))).toBe(1);
  });

  it("4 promotions in 2026 and 1 held to Jan 1: a 5th on Dec 31 is still allowed; a 6th of 2026 is not", async () => {
    const phone = "+18455550932";
    for (const m of ["02", "04", "06", "08"]) await promo(phone, `2026-${m}-10T16:00:00Z`, null);
    await promo(phone, "2026-12-30T02:30:00Z", "2027-01-01T14:00:00Z", "queued");
    const customer = { smsOptOut: false, marketingOptIn: true, timeZone: "America/New_York" } as never;
    const dec31noon = new Date("2026-12-31T17:00:00Z");
    expect(await promosThisYear(phone, dec31noon)).toBe(4);
    expect(await checkEligibility({ to: phone, kind: "marketing", customer, now: dec31noon })).toBeNull();
    await promo(phone, "2026-12-31T17:00:00Z", null);
    expect(await checkEligibility({ to: phone, kind: "marketing", customer, now: new Date("2026-12-31T18:00:00Z") })).toBe("yearly_limit");
    // and 2027 counts the held one only
    expect(await promosThisYear(phone, new Date("2027-01-05T17:00:00Z"))).toBe(1);
  });
});
