import { beforeAll, describe, expect, it, vi } from "vitest";

/* Amsterdam fix part 2 (Abraham, Dec 2, 2026, 6:39 PM ET): New Booking's directory suggestions are ordered by how well
 * they match what was typed (the unit, then the ZIP, then the town, then the whole street name); the household with
 * the matching unit never sorts last; the number shown (12) is the Owner's in All Settings. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { db, schema } from "@/lib/db";
import { directorySuggestAction } from "@/app/admin/(app)/pos/actions";
import { directoryMatchScore, directorySuggestMax, parseAddressQuery } from "@/lib/directory-address-query";
import { saveSetting } from "@/lib/settings";

beforeAll(async () => {
  const units = ["101", "102", "103", "104", "201", "202", "203", "204", "205", "206", "207", "208", "209"];
  await db.insert(schema.directoryEntries).values([
    ...units.map((u, i) => ({ lastName: `Family${i}`, firstName: "A", house: "6", street: "AMSTERDAM WAY", unit: u, town: "Kiryas Joel", zip: "10950", phone: `+1845555${String(1000 + i)}` })),
    { lastName: "Spitzer", firstName: "Joel", house: "6", street: "AMSTERDAM WAY", unit: "301", town: "Monroe", zip: "10950", phone: "+18455552000" },
  ]);
});

describe("Amsterdam fix: directory suggestions, best match first", () => {
  it("6 Amsterdam Way, unit 301, Monroe, NY 10950: the unit 301 household first", async () => {
    const r = await directorySuggestAction("6 Amsterdam Way, unit 301, Monroe, NY 10950");
    expect(r[0]).toMatchObject({ lastName: "Spitzer", unit: "301" });
  });

  it("6 Amsterdam 301 (no comma, no street kind): the unit 301 household first", async () => {
    const r = await directorySuggestAction("6 Amsterdam 301");
    expect(r[0]).toMatchObject({ lastName: "Spitzer", unit: "301" });
  });

  it("6 Amsterdam, Monroe: the household in the town typed first", async () => {
    const r = await directorySuggestAction("6 Amsterdam, Monroe");
    expect(r[0]).toMatchObject({ lastName: "Spitzer" });
  });

  it("the score: unit, then ZIP, then town, then the whole street name", () => {
    const q = parseAddressQuery("6 Amsterdam Way, unit 301, Monroe, NY 10950")!;
    const row = { unit: "301", zip: "10950", town: "Monroe", street: "AMSTERDAM WAY" };
    expect(directoryMatchScore(row, q)).toBe(15);
    expect(directoryMatchScore({ ...row, unit: "101" }, q)).toBe(7);
    expect(directoryMatchScore({ ...row, unit: "101", town: "Kiryas Joel" }, q)).toBe(5);
  });

  it("the number shown is the Owner's: 12 to start, 5 to 50", async () => {
    expect(await directorySuggestAction("6 Amsterdam")).toHaveLength(12);
    expect(directorySuggestMax({})).toBe(12);
    expect(directorySuggestMax({ directorySuggestMax: "3" })).toBe(12);
    expect(directorySuggestMax({ directorySuggestMax: "20" })).toBe(20);
    await saveSetting("directorySuggestMax" as never, "20" as never, null, "test");
    const all = await directorySuggestAction("6 Amsterdam");
    expect(all).toHaveLength(14);
    expect(all.some((x) => x.lastName === "Spitzer")).toBe(true);
  });
});
