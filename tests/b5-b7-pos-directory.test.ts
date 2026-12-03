import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Hark for Abraham, Dec 1, 2026 (Admin > New Booking):
   B5: an address typed is matched by its parts (house exactly, street short or long form, unit exactly, town / zip).
   B6: a picked name is last name first ("Gluck, Mordche"), as householdName().
   B7: a search icon beside the name, phone and address fields searches the Directory by what is typed and a pick fills
       all three fields; a switch turns the Directory off (no suggestions, nothing replaced, typed values saved). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true, emailed: false, message: "" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createBookingAction, directorySuggestAction } from "@/app/admin/(app)/pos/actions";
import { parseAddressQuery } from "@/lib/directory-address-query";
import { fillFromDirectory } from "@/lib/pos-directory-fill";
import { householdName } from "@/lib/directory";

const shown = (e: string) => {
  const d = e.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
};
const entry = (lastName: string, firstName: string, house: string, street: string, unit: string | null, phone: string | null, town = "Kiryas Joel", zip = "10950") => ({ lastName, firstName, house, street, unit, town, zip, phone });

beforeAll(async () => {
  await db.insert(schema.directoryEntries).values([
    entry("Gluck", "Mordche", "48", "SATMAR DR", "302", "+18453251413"),
    entry("Weiss", "Yoel", "48", "SATMAR DR", "101", "+18453250001"),
    entry("Braun", "Chaim", "48", "SATMAR DR", "2", "+18453250002"),
    entry("Katz", "Moshe", "480", "SATMAR DR", null, "+18453250003"),
    entry("Roth", "Lipa", "4", "SATMAR DR", null, "+18453250004"),
    entry("Fried", "Leib", "48", "BAKERTOWN RD", null, "+18453250005"),
    entry("Stern", "Avrum", "12", "SATMAR DR", "5", "+18453250006"),
    entry("Gross", "Dovid", "48", "SATMAR DR", "302", "+18453250007", "Monroe", "10950"),
  ]);
});

describe("B5: the address is matched by its parts", () => {
  it("'48 Satmar Dr': only 48 Satmar Drive, every unit, in unit order; never 480 or another street", async () => {
    const r = await directorySuggestAction("48 Satmar Dr");
    expect(r.length).toBe(4);
    expect(r.every((h) => h.house === "48" && h.street === "SATMAR DR")).toBe(true);
    expect(r.map((h) => h.unit)).toEqual(["2", "101", "302", "302"]);
  });
  it("'48 Satmar Drive unit 302' (and apt / # / a number after the street): that unit first", async () => {
    for (const q of ["48 Satmar Drive unit 302", "48 Satmar Dr apt 302", "48 Satmar Dr #302", "48 Satmar Drive 302"]) {
      const r = await directorySuggestAction(q);
      expect(r[0].unit, q).toBe("302");
      expect(r[1].unit, q).toBe("302");
      expect(r.every((h) => h.house === "48"), q).toBe(true);
    }
  });
  it("a town or zip typed also filters", async () => {
    const r = await directorySuggestAction("48 Satmar Dr unit 302, Monroe");
    expect(r.map((h) => h.lastName)).toEqual(["Gross"]);
    expect((await directorySuggestAction("48 Satmar Dr 10950")).length).toBe(4);
  });
  it("'4 Satmar' never returns 48 or 480", async () => {
    const r = await directorySuggestAction("4 Satmar");
    expect(r.map((h) => h.house)).toEqual(["4"]);
  });
  it("no exact match: close ones (the same house number on a street word typed), never another house", async () => {
    const r = await directorySuggestAction("48 Satmar Avenue");
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((h) => h.house === "48")).toBe(true);
  });
  it("'Satmar' alone still lists the street; a phone number and a name still work", async () => {
    const street = await directorySuggestAction("Satmar");
    expect(street.length).toBeGreaterThanOrEqual(7);
    expect((await directorySuggestAction("845-325-1413")).map((h) => h.lastName)).toEqual(["Gluck"]);
    expect((await directorySuggestAction("Gluck")).map((h) => h.lastName)).toEqual(["Gluck"]);
  });
  it("a picked address typed back in (with its unit, town, NY and zip) finds the same entry first", async () => {
    const [g] = await directorySuggestAction("845-325-1413");
    expect(g.address).toBe("48 Satmar Drive, unit 302, Kiryas Joel, NY 10950");
    const q = parseAddressQuery(g.address)!;
    expect(q).toMatchObject({ house: "48", unit: "302", town: "Kiryas Joel", zip: "10950" });
    const r = await directorySuggestAction(g.address);
    expect(r[0].lastName).toBe("Gluck"); // the unit first, then the house's other units in Kiryas Joel
    expect(r.map((h) => h.lastName)).not.toContain("Gross"); // the same house and unit in Monroe is not this town
  });
});

describe("B6 and B7: a pick fills the three fields, last name first", () => {
  const empty = { name: "", phone: "", address: "", email: "x@y.z" };
  it("by address, by phone and by name: name, phone and full address all filled", async () => {
    for (const q of ["48 Satmar Drive unit 302", "845-325-1413", "Gluck"]) {
      const [h] = await directorySuggestAction(q);
      const f = fillFromDirectory(empty, h, shown);
      expect(f, q).toEqual({ name: "Gluck, Mordche", phone: "(845) 325-1413", address: "48 Satmar Drive, unit 302, Kiryas Joel, NY 10950", email: "x@y.z" });
    }
  });
  it("householdName is the one rule (Directory screen and New Booking)", () => {
    expect(householdName({ lastName: "Gluck", firstName: "Mordche" })).toBe("Gluck, Mordche");
    expect(householdName({ lastName: "Gluck", firstName: "" })).toBe("Gluck");
  });
  it("the form: icon beside name, phone and address; the switch stops suggestions and the icons; on again works", () => {
    const src = readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8");
    for (const k of ["name", "phone", "address"]) expect(src).toContain(`{searchIcon("${k}")}`);
    expect(src).toContain('title={w("dirSearchIcon", "Search the Directory")}');
    expect(src).toContain('{w("dirSwitch", "Use the Directory")}');
    expect(src).toMatch(/setLookFor\(useDirectory \? \{ field: k, text: e\.target\.value \} : null\)/);
    expect(src).toMatch(/useDirectory && lookFor\?\.field === k && hits\.length > 0/);
    expect(src).toMatch(/const searchIcon = [^]*?useDirectory \? \(/);
    expect(src).toMatch(/const searchNow = [^]*?if \(!useDirectory\) return;/);
    expect(src).toContain("fillFromDirectory(f, h, phoneShown)");
    expect(src).not.toContain("[h.firstName, h.lastName]");
  });
  it("switch off: the booking saves the typed name and address as entered (nothing replaced)", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Royal Castle", priceCents: 18999, quantity: 5, active: true }).returning();
    const r = await createBookingAction({ name: "Mordche Gluck (cousin)", phone: "845-325-1413", email: "", address: "48 Satmar Dr, Kiryas Joel, NY 10950", deliveryTime: "", notes: "", termsVia: "phone", amountPaid: "", date: "2027-03-16", items: { [p.id]: 1 }, payment: "later" } as never);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, r.orderId!));
    expect(o.deliveryAddress).toBe("48 Satmar Dr, Kiryas Joel, NY 10950");
    const [cu] = await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId!));
    expect(cu.name).toBe("Mordche Gluck (cousin)");
  });
});

describe("decided item A20: fuzzy names (Off by default)", () => {
  it("Off: a misspelled name finds nobody; On: one letter off finds it, closest first; house numbers are never fuzzy", async () => {
    const { saveSetting, SETTING_DEFAULTS } = await import("@/lib/settings");
    expect((SETTING_DEFAULTS as unknown as Record<string, unknown>).directoryFuzzyOn).toBe(false);
    expect(await directorySuggestAction("Glick")).toEqual([]);
    await saveSetting("directoryFuzzyOn", true);
    try {
      expect((await directorySuggestAction("Glick")).map((h) => h.lastName)).toEqual(["Gluck"]);
      expect((await directorySuggestAction("Gluk Mordche")).map((h) => h.lastName)).toEqual(["Gluck"]);
      expect((await directorySuggestAction("Grose")).map((h) => h.lastName)).toEqual(["Gross"]);
      expect(await directorySuggestAction("Zzzzz")).toEqual([]);
      // an exact start still wins, with no fuzzy extras
      expect((await directorySuggestAction("Gluck")).map((h) => h.lastName)).toEqual(["Gluck"]);
      // an address is matched by its parts, never fuzzy: 49 Satmar Dr is not 48
      expect(await directorySuggestAction("49 Satmar Dr")).toEqual([]);
    } finally {
      await saveSetting("directoryFuzzyOn", false);
    }
  });
  it("the distance rule", async () => {
    const { fuzzyNameScore, editDistance } = await import("@/lib/directory-address-query");
    expect(editDistance("Gluck", "Glick")).toBe(1);
    expect(fuzzyNameScore("Glick", "Gluck")).toBe(1);
    expect(fuzzyNameScore("Gl", "Gluck")).toBeNull(); // too short to guess
    expect(fuzzyNameScore("Glxxk", "Gluck")).toBeNull();
    expect(fuzzyNameScore("Weinberger", "Weinbergre")).toBe(2);
  });
});
