import { describe, expect, it, vi } from "vitest";

/* Q13 (built behind a Books Options choice; today stays): tax ID numbers kept here, encrypted, Owner only, views logged. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const me = { userId: null as number | null, role: "owner", name: "Owner", phone: "" };
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => me }));
process.env.KEYS_SECRET = "test-secret-for-tax-ids";

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { addTaxId, cleanTaxId, listTaxIds, retireTaxId, showTaxId } from "@/lib/books-tax-ids";

describe("Q13: tax ID numbers", () => {
  it("numbers are checked", () => {
    expect(cleanTaxId("ein", "12-3456789")).toBe("123456789");
    expect(cleanTaxId("ssn", "123 45 6789")).toBe("123456789");
    expect(cleanTaxId("itin", "123-45-6789")).toBeNull();
    expect(cleanTaxId("ein", "1234")).toBeNull();
    expect(cleanTaxId("vat", "123456789")).toBeNull();
  });

  it("off (today): refused; on: stored encrypted, masked, shown only to the Owner and each view logged; retired not deleted", async () => {
    await expect(addTaxId({ name: "Hup Up Attractions", type: "ein", number: "12-3456789", userId: null })).rejects.toThrow(/kept with the accountant/);
    await saveSetting("booksTaxIds", "stored");
    const r = await addTaxId({ name: "Hup Up Attractions", type: "ein", number: "12-3456789", userId: null });
    const raw = JSON.stringify((await db.select().from(schema.bookRecords))[0]);
    expect(raw).not.toContain("123456789");
    expect(raw).not.toContain("3456789");
    expect(await listTaxIds()).toEqual([{ id: r.id, name: "Hup Up Attractions", type: "ein", typeLabel: "Employer Number", masked: "••-•••6789", retired: false }]);
    expect(await showTaxId(r.id, null)).toBe("12-3456789");
    const logs = (await db.select().from(schema.auditLog)).map((a) => a.action);
    expect(logs).toContain("books.tax_id_added");
    expect(logs).toContain("books.tax_id_viewed");
    expect(JSON.stringify(await db.select().from(schema.auditLog))).not.toContain("3456789");
    me.role = "secretary";
    await expect(showTaxId(r.id, null)).rejects.toThrow(/Only the Owner/);
    await expect(addTaxId({ name: "X", type: "ssn", number: "123-45-6789", userId: null })).rejects.toThrow(/Only the Owner/);
    me.role = "owner";
    await retireTaxId(r.id, null);
    expect((await listTaxIds())[0].retired).toBe(true);
    expect(await db.select().from(schema.bookRecords)).toHaveLength(1);
  });
});
