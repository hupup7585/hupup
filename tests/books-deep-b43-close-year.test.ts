import { describe, expect, it, vi } from "vitest";

/* Books deep check B-43 (Dec 3, 2026): closing the year is blocked until every step is ticked; then all twelve months
   are locked. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import * as B from "@/lib/books";
import * as Y from "@/lib/books-year-close";

const all = Y.YEAR_CLOSE_STEPS.map((s) => s.key) as string[];

describe("close the year", () => {
  it("blocked until ticked; then every month is locked", async () => {
    expect((await Y.yearCloseStatus(2027)).lockedMonths).toBe(0);
    await expect(Y.closeYear(2027, all.slice(0, 4), null, "2028-01-15")).rejects.toThrow("Tick every step first");
    await expect(Y.closeYear(2027, all, null, "2027-12-31")).rejects.toThrow("after it ends");
    expect(await Y.closeYear(2027, all, null, "2028-01-15")).toBe(12);
    const st = await Y.yearCloseStatus(2027);
    expect(st.allLocked).toBe(true);
    await expect(B.addEntry({ entryDate: "2027-06-01", kind: "income", amountCents: 100, method: "cash" }, null)).rejects.toThrow("locked");
  });
});
