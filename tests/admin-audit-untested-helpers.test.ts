import { beforeAll, describe, expect, it, vi } from "vitest";

/* Admin deep audit (Dec 4, 2026): Admin helpers that had no test of their own: the Directory's household name, the
   address split used for the payment link and billing address, the phone search in the database, and New Booking's
   nearest options (Off = nothing). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { householdName } from "@/lib/household-name";
import { splitUsAddress } from "@/lib/address-split";
import { phoneMatchSql, phoneRankSql } from "@/lib/phone-search-sql";
import { posAlternatives } from "@/lib/pos-alternatives";

describe("householdName", () => {
  it("last name first; a missing part is left out; spaces trimmed", () => {
    expect(householdName({ lastName: "Schwartz", firstName: "Avram" })).toBe("Schwartz, Avram");
    expect(householdName({ lastName: " Schwartz ", firstName: "" })).toBe("Schwartz");
    expect(householdName({ lastName: "", firstName: "Avram" })).toBe("Avram");
    expect(householdName({ lastName: "", firstName: " " })).toBe("");
  });
});

describe("splitUsAddress", () => {
  it("the forms in its notes", () => {
    expect(splitUsAddress("99 Nowhere Lane, Unit 2, Monroe, NY 10950")).toEqual({ street: "99 Nowhere Lane, Unit 2", city: "Monroe", state: "NY", zip: "10950" });
    expect(splitUsAddress("12 Forest Rd, Monroe NY 10950")).toEqual({ street: "12 Forest Rd", city: "Monroe", state: "NY", zip: "10950" });
    expect(splitUsAddress("12 Forest Road, Monroe, NY, 10950")).toEqual({ street: "12 Forest Road", city: "Monroe", state: "NY", zip: "10950" });
    expect(splitUsAddress("7 Bakertown Rd, Monroe, New York 10950")).toEqual({ street: "7 Bakertown Rd", city: "Monroe", state: "NY", zip: "10950" });
  });
  it("small letters for the state, a ZIP+4, extra spaces", () => {
    expect(splitUsAddress("  5  Main St,  Monroe, ny 10950-1234 ")).toEqual({ street: "5 Main St", city: "Monroe", state: "NY", zip: "10950" });
  });
  it("anything unclear stays in the street, with the ZIP when there is one; empty is empty", () => {
    expect(splitUsAddress("5 Main St Monroe 10950")).toEqual({ street: "5 Main St Monroe 10950", zip: "10950" });
    expect(splitUsAddress("5 Main St")).toEqual({ street: "5 Main St" });
    expect(splitUsAddress("")).toEqual({});
    expect(splitUsAddress(null)).toEqual({});
  });
});

describe("phone search in the database", () => {
  beforeAll(async () => {
    for (const [name, phone] of [["Exact", "(845) 555-4001"], ["Plus", "+18455554002"], ["Other", "914-555-7777"]]) await db.insert(schema.customers).values({ name, phone });
  });
  const find = async (digits: string) => (await db.select({ name: schema.customers.name }).from(schema.customers).where(phoneMatchSql(schema.customers.phone, digits) as never).orderBy(phoneRankSql(schema.customers.phone, digits) as never, schema.customers.name)).map((r) => r.name);
  it("a full number in any format; the start; the number after the area code; the last 4", async () => {
    expect(await find("8455554001")).toEqual(["Exact"]);
    expect(await find("18455554002")).toEqual(["Plus"]);
    expect(await find("845555")).toEqual(["Exact", "Plus"]);
    expect(await find("5554")).toEqual(["Exact", "Plus"]); // after the area code
    expect(await find("7777")).toEqual(["Other"]); // the last 4
    expect(await find("123456")).toEqual([]);
  });
});

describe("New Booking: nearest options", () => {
  it("Off (default): nothing is shown", async () => {
    expect(await posAlternatives(1, "2027-03-03")).toBeNull();
  });
});
