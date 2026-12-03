import { describe, expect, it, vi } from "vitest";

/* Books deep audit (Dec 3, 2026): a crafted form value such as "constructor" or "toString" is not a chargeback status,
   record kind or report grouping (the "in" check also matched names every object has). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { addChargeback, setChargebackStatus } from "@/lib/books-chargebacks";
import { addRecord } from "@/lib/books-records";
import { isDimension } from "@/lib/books-profit-by";

describe("Books audit: names every object has are refused", () => {
  it("chargeback status", async () => {
    const cb = await addChargeback({ provider: "stripe", amountCents: 1000, status: "constructor" }, null);
    expect(cb.status).toBe("open");
    await expect(setChargebackStatus(cb.id, "toString", null)).rejects.toThrow(/Choose Open, Won or Lost/);
    expect((await db.select().from(schema.bookChargebacks))[0].status).toBe("open");
  });
  it("record kind", async () => {
    for (const kind of ["constructor", "toString", "__proto__"]) await expect(addRecord({ kind, title: "x", details: {}, userId: null })).rejects.toThrow(/Choose what kind of record/);
    expect(await db.select().from(schema.bookRecords)).toEqual([]);
  });
  it("profit grouping", () => {
    expect(["constructor", "toString", "__proto__"].map(isDimension)).toEqual([false, false, false]);
  });
});
