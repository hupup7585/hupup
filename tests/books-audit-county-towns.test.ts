import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Books audit Dec 2, 2026: the sales tax report finds the county from the delivery town, from a list fixed in code. A
   town not on it was "Orange (check)" with no way to add it. The Owner adds towns in Bookkeeping, Settings. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner" }) }));

import { db, schema } from "@/lib/db";
import { addEntry, countyFor } from "@/lib/books";
import { parseCountyTowns } from "@/lib/books-settings";
import { salesTaxSummary } from "@/lib/books-reports";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";

describe("reading the Owner's list", () => {
  it("empty = nothing added (as before)", () => {
    expect(SETTING_DEFAULTS.booksCountyTowns).toBe("");
    expect(parseCountyTowns("")).toEqual({});
  });
  it("one county per line, towns by commas", () => {
    expect(parseCountyTowns("rockland: Hillcrest, Pomona\nSullivan: Ellenville")).toEqual({ Rockland: ["hillcrest", "pomona"], Sullivan: ["ellenville"] });
  });
  it("text it can't read is refused", () => {
    for (const bad of ["Hillcrest", "Rockland:", "Rockland: 123", Array.from({ length: 11 }, (_, i) => `County${"abcdefghijk"[i]}: town`).join("\n")]) expect(parseCountyTowns(bad)).toBeNull();
  });
});

describe("finding the county", () => {
  it("a town on no list is Orange (check); added, it is its county; built-in towns unchanged", () => {
    expect(countyFor("5 Main St, Hillcrest NY")).toBe("Orange (check)");
    const extra = parseCountyTowns("Rockland: Hillcrest")!;
    expect(countyFor("5 Main St, Hillcrest NY", extra)).toBe("Rockland");
    expect(countyFor("5 Main St, Monroe NY", extra)).toBe("Orange");
  });
  it("the sales tax report puts an earlier Orange (check) booking payment in its county once the town is added", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-04-02", pickupDate: "2027-04-03", subtotalCents: 10000, deliveryFeeCents: 0, taxCents: 813, totalCents: 10813, deliveryAddress: "5 Main St, Hillcrest NY" } as never).returning();
    await addEntry({ entryDate: "2027-04-02", kind: "income", category: "Bookings", amountCents: 10813, taxCents: 813, method: "cash", orderId: o.id, county: "Orange (check)", source: "auto" } as never, null);
    const before = await salesTaxSummary("2027-04-01", "2027-04-30");
    expect(before.rows.map((r) => r.county)).toEqual(["Orange (check)"]);
    await saveSetting("booksCountyTowns", "Rockland: Hillcrest");
    const after = await salesTaxSummary("2027-04-01", "2027-04-30");
    expect(after.rows.map((r) => r.county)).toEqual(["Rockland"]);
    expect(after.taxCents).toBe(before.taxCents);
    await saveSetting("booksCountyTowns", "");
  });
});

describe("a new booking payment", () => {
  it("gets the added town's county", async () => {
    const { recordBookingPayment } = await import("@/lib/books");
    const { eq } = await import("drizzle-orm");
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-05-02", pickupDate: "2027-05-03", subtotalCents: 10000, deliveryFeeCents: 0, taxCents: 0, totalCents: 10000, deliveryAddress: "9 Elm St, Hillcrest NY" } as never).returning();
    await saveSetting("booksCountyTowns", "Rockland: Hillcrest");
    await recordBookingPayment(o.id, 10000, "cash", "county-test-1", "2027-05-02");
    const [e] = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, o.id));
    expect(e.county).toBe("Rockland");
    await saveSetting("booksCountyTowns", "");
  });
});

describe("in Admin", () => {
  it("Bookkeeping, Settings saves it (Owner only, undo), and refuses text it can't read", async () => {
    const { saveBooksNumbersAction } = await import("@/app/admin/(app)/bookkeeping/books-numbers-actions");
    const base = { agingDays: "30, 60, 90", matchDays: "5", amount1099: "", accountantOk: false };
    expect(await saveBooksNumbersAction({ ...base, countyTowns: "Hillcrest" })).toMatchObject({ ok: false });
    expect(await saveBooksNumbersAction({ ...base, countyTowns: " Rockland: Hillcrest \n\n" })).toMatchObject({ ok: true });
    const { getSettings } = await import("@/lib/settings");
    expect((await getSettings()).booksCountyTowns).toBe("Rockland: Hillcrest");
    await saveBooksNumbersAction({ ...base, countyTowns: "" });
    const form = readFileSync("src/app/admin/(app)/bookkeeping/BooksNumbersForm.tsx", "utf8");
    expect(form).toContain("data-county-towns");
  });
});
