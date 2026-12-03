import { describe, expect, it, vi } from "vitest";

/* Books audit Dec 3, 2026: the customer statement found invoices by the exact name typed, so one customer typed two
   ways ("Cohen Family", "cohen  family ") had two statements, each with part of the balance. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { createDoc, issueDoc, statement } from "@/lib/invoices";

describe("statement: one customer typed two ways", () => {
  it("shows the invoices of the same name in any capitals and spacing, and no one else's", async () => {
    for (const [name, cents] of [["Cohen Family", 10_000], ["cohen  family ", 5_000], ["Cohen Families", 7_000]] as const) {
      const d = await createDoc({ kind: "invoice", customerName: name, issueDate: "2027-10-01", lines: [{ description: "Bounce house", qty: 1, unitCents: cents }], taxCents: 0 } as never, null);
      await issueDoc(d.id, null);
    }
    const rows = await statement("Cohen Family");
    expect(rows).toHaveLength(2);
    expect(rows.at(-1)!.balanceCents).toBe(15_000);
    expect((await statement(" COHEN FAMILY")).at(-1)!.balanceCents).toBe(15_000);
    expect((await statement("Cohen Families")).at(-1)!.balanceCents).toBe(7_000);
  });
});
