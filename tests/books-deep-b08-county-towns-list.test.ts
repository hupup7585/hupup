import { describe, expect, it, vi } from "vitest";

/* Books deep check B-08 (Dec 3, 2026): the whole town list is editable (Books Options, Towns and Their Counties; the
   original list to start, saved as empty); removing a town moves its sales to "Orange (check)"; the Tax tab's "Sales
   With a Town We Could Not Place" adds a town to a county and moves its earlier sales. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ userId: null, role: "owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));

import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";
import { formatCountyTowns, parseFullCountyTowns } from "@/lib/books-settings";
import { getSettings } from "@/lib/settings";

const call = async (fn: (f: FormData) => Promise<unknown>, o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  try {
    await fn(f);
    return "";
  } catch (e) {
    return String((e as Error).message);
  }
};
const sale = async (town: string, date: string) => {
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: date, pickupDate: date, subtotalCents: 10_000, taxCents: 813, totalCents: 10_813, paidCents: 10_813, refundedCents: 0, deliveryAddress: `1 Main St, ${town}, NY 10950` }).returning();
  await B.recordBookingPayment(o.id, 10_813, "cash", null, date);
  return o.id;
};
const counties = async (d: string) => Object.fromEntries((await (await import("@/lib/books-reports")).salesTaxSummary(d, d)).rows.map((r) => [r.county, r.taxCents]));

describe("the whole town list", () => {
  it("starts as the original list; saving it unchanged keeps today's (empty)", async () => {
    const { saveBooksOptionsAction } = await import("@/app/admin/(app)/bookkeeping/books-options-actions");
    expect(parseFullCountyTowns(formatCountyTowns(B.COUNTY_TOWNS))).toEqual(B.COUNTY_TOWNS);
    expect((await saveBooksOptionsAction({ booksCountyTownsAll: formatCountyTowns(B.COUNTY_TOWNS) }, [])).ok).toBe(true);
    expect(String((await getSettings() as unknown as Record<string, unknown>).booksCountyTownsAll ?? "")).toBe("");
    expect((await saveBooksOptionsAction({ booksCountyTownsAll: "Orange monroe" }, [])).ok).toBe(false);
  });
  it("removing a town moves its sales to Orange (check); moving it puts them in the new county; empty goes back", async () => {
    const { saveBooksOptionsAction } = await import("@/app/admin/(app)/bookkeeping/books-options-actions");
    await sale("Chester", "2027-02-03");
    expect(await counties("2027-02-03")).toEqual({ Orange: 813 });
    const without = { ...B.COUNTY_TOWNS, Orange: B.COUNTY_TOWNS.Orange.filter((t) => t !== "chester") };
    expect((await saveBooksOptionsAction({ booksCountyTownsAll: formatCountyTowns(without) }, [])).ok).toBe(true);
    expect(await counties("2027-02-03")).toEqual({ "Orange (check)": 813 });
    expect(B.countyFor("5 Elm, Chester, NY", await B.ownerCountyTowns())).toBe("Orange (check)");
    expect((await saveBooksOptionsAction({ booksCountyTownsAll: formatCountyTowns({ ...without, Rockland: [...B.COUNTY_TOWNS.Rockland, "chester"] }) }, [])).ok).toBe(true);
    expect(await counties("2027-02-03")).toEqual({ Rockland: 813 });
    expect((await saveBooksOptionsAction({ booksCountyTownsAll: "" }, [])).ok).toBe(true);
    expect(await counties("2027-02-03")).toEqual({ Orange: 813 });
  });
  it("a town on no list: the Owner places it, and its earlier sales move", async () => {
    const { placeTownAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    await sale("Hillcrest", "2027-03-03");
    expect(await counties("2027-03-03")).toEqual({ "Orange (check)": 813 });
    expect(await call(placeTownAction, { town: "Hillcrest", county: "Rockland" })).toContain("Hillcrest is now in Rockland County for sales tax.");
    expect(await counties("2027-03-03")).toEqual({ Rockland: 813 });
    expect(await call(placeTownAction, { town: "12 Main", county: "Rockland" })).toContain("Write the town name in letters");
  });
});
