import { describe, expect, it, vi } from "vitest";

/* Books deep check B-26 (Dec 3, 2026): the names of the entry kinds and payment methods are Bookkeeping words
   (Settings, Wording; today's names to start). A changed name shows on the ledger download; the kinds stay. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";
import { KIND_LABEL } from "@/lib/books";
import { clearWordsCache, loadWords } from "@/lib/customer-words";
import { bookKindName, bookMethodName } from "@/lib/bookkeeping-tab-names";
import { METHOD_LABEL } from "@/lib/books-reports";

describe("Bookkeeping words", () => {
  it("start as today's names", async () => {
    await loadWords();
    for (const [k, v] of Object.entries(KIND_LABEL)) expect(bookKindName(k)).toBe(v);
    for (const [k, v] of Object.entries(METHOD_LABEL)) expect(bookMethodName(k)).toBe(v);
  });

  it("a changed name shows in the ledger download and the payments report; the kind saved stays", async () => {
    await db.insert(schema.appSettings).values([{ key: "words.bookkind.contractor", value: "Payroll" as never }, { key: "words.bookmethod.zelle", value: "Zelle (bank app)" as never }]);
    clearWordsCache();
    const e = await B.addEntry({ entryDate: "2027-02-02", kind: "contractor", amountCents: 5000, method: "cash", personName: "Moshe" }, null);
    await B.addEntry({ entryDate: "2027-02-02", kind: "income", amountCents: 7000, method: "zelle" }, null);
    const R = await import("@/lib/books-reports");
    const [ledger] = await R.buildBookReport("ledger", "2027-02-01", "2027-02-28");
    expect(ledger.rows.find((r) => r[0] === e.id)?.[2]).toBe("Payroll");
    const by = await R.buildBookReport("by-method", "2027-02-01", "2027-02-28");
    expect(JSON.stringify(by)).toContain("Zelle (bank app)");
    expect(e.kind).toBe("contractor");
  });
});
