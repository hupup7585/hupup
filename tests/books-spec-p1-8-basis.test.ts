import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Books Spec P1-8 (Dec 3, 2026): reports say their method (cash basis) and since when. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { basisLine } from "@/lib/books-basis";

describe("Books Spec P1-8: method on reports", () => {
  it("cash basis, since the opening date; the deposit view is named when the accountant turned it on", async () => {
    expect(await basisLine()).toMatch(/^Method: cash basis \(money counts/);
    await saveSetting("bookOpeningDate" as never, "2026-01-01" as never);
    expect(await basisLine()).toMatch(/cash basis since 2026-01-01/);
    await saveSetting("booksDepositRecognition", "eventDay");
    await saveSetting("booksOptionsAccountantOk", "booksDepositRecognition");
    expect(await basisLine()).toMatch(/earned on the event day \(a view/);
  });
  it("on the print view and the Excel file; CSV files unchanged", () => {
    expect(readFileSync("src/app/admin/(app)/bookkeeping/print/page.tsx", "utf8")).toMatch(/data-basis-line/);
    const route = readFileSync("src/app/api/admin/books/export/route.ts", "utf8");
    expect(route).toMatch(/buildXlsx\(\[\.\.\.sheets, about\]\)/);
    expect(route.slice(route.indexOf('if (format === "csv")'), route.indexOf("const about"))).not.toMatch(/basisLine/);
  });
});
