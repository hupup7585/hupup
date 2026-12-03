import { describe, expect, it, vi } from "vitest";

/* Books audit Dec 2, 2026: the 1099 list grouped by the exact name typed, so one person typed two ways was two people,
   each under the 1099 amount. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { addEntry } from "@/lib/books";
import { people1099 } from "@/lib/books-reports";

describe("1099 list", () => {
  it("the same name in other capitals or spacing is one person, and needs a 1099 together", async () => {
    await addEntry({ entryDate: "2027-03-01", kind: "contractor", amountCents: 120_000, method: "check", checkNo: "501", personName: "John Smith" } as never, null);
    await addEntry({ entryDate: "2027-05-01", kind: "contractor", amountCents: 100_000, method: "check", checkNo: "502", personName: " john  smith " } as never, null);
    await addEntry({ entryDate: "2027-05-02", kind: "contractor", amountCents: 50_000, method: "check", checkNo: "503", personName: "Jane Doe" } as never, null);
    const rows = await people1099(2027);
    expect(rows).toEqual([
      { name: "John Smith", cents: 220_000, payments: 2, needs1099: true },
      { name: "Jane Doe", cents: 50_000, payments: 1, needs1099: false },
    ]);
  });
});
