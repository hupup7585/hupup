import { describe, expect, it, vi } from "vitest";
/* Deep check Nov 30 03:00 Z20: "up to 5 promotions per calendar year": a promotion written Dec 31 at 9:30 PM (held for
   quiet hours) and sent Jan 1 counts for the new year. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { db, schema } from "@/lib/db";
import { promosThisYear } from "@/lib/sms";
describe("Z20: promotions counted by the year they go out", () => {
  it("written Dec 31 2026, sent Jan 1 2027: counts in 2027", async () => {
    const phone = "+18455550920";
    await db.insert(schema.messages).values({ direction: "out", kind: "marketing", contactPhone: phone, toNumber: phone, body: "promo", status: "sent", createdAt: new Date("2027-01-01T02:30:00Z"), sendAfter: new Date("2027-01-01T14:00:00Z") } as never);
    expect(await promosThisYear(phone, new Date("2027-01-02T17:00:00Z"))).toBe(1);
    // (in 2026 it is the year start that matters: Jan 1 2026 <= any time, so 2026 queries are unchanged)
  });
});

describe("deep check Nov 30 11:58 B31: and never in the year before too", () => {
  it("held from Dec 31, 2027 to Jan 1, 2028: not in 2027's count", async () => {
    const phone = "+18455550931";
    await db.insert(schema.messages).values({ direction: "out", kind: "marketing", contactPhone: phone, toNumber: phone, body: "promo", status: "held", createdAt: new Date("2028-01-01T02:30:00Z"), sendAfter: new Date("2028-01-01T14:00:00Z") } as never);
    expect(await promosThisYear(phone, new Date("2027-12-31T17:00:00Z"))).toBe(0);
    expect(await promosThisYear(phone, new Date("2028-01-01T17:00:00Z"))).toBe(1);
  });
});
