import { describe, expect, it, vi } from "vitest";

/* Books deep check B-07, B-10, B-11, B-12 (Dec 3, 2026): the estimated tax schedule (person today, C-Corporation, off;
   accountant's OK), due dates moved off weekends and holidays (Off to start), the Tax tab says Annual or Part-quarterly,
   and part-quarterly (monthly) sales tax periods. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ userId: null, role: "owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));

import { readFileSync } from "node:fs";
import { estimatedTaxDates, nextBusinessDay, parseGovHolidays, reminders, salesTaxPeriods } from "@/lib/books";
import { salesTaxFrequency } from "@/lib/books-settings";

describe("estimated tax dates", () => {
  it("person (today), C-Corporation, off", () => {
    expect(estimatedTaxDates(2027).map((d) => d.due)).toEqual(["2027-04-15", "2027-06-15", "2027-09-15", "2028-01-15"]);
    expect(estimatedTaxDates(2027, "ccorp").map((d) => d.due)).toEqual(["2027-04-15", "2027-06-15", "2027-09-15", "2027-12-15"]);
    expect(estimatedTaxDates(2027, "off")).toEqual([]);
  });
});

describe("due dates off weekends and holidays", () => {
  it("the next business day; listed holidays too", () => {
    expect(nextBusinessDay("2027-03-20")).toBe("2027-03-22"); // a Saturday
    expect(nextBusinessDay("2027-06-20")).toBe("2027-06-21"); // a Sunday
    expect(nextBusinessDay("2027-09-20")).toBe("2027-09-20"); // a Monday
    expect(nextBusinessDay("2027-07-05", new Set(["2027-07-05"]))).toBe("2027-07-06");
    expect(parseGovHolidays("2027-07-05 Independence Day (observed)\n2027-12-24")).toEqual(new Set(["2027-07-05", "2027-12-24"]));
    expect(parseGovHolidays("July 5")).toBeNull();
    expect(parseGovHolidays("2027-02-31 Bad")).toBeNull();
  });
  it("reminders: Off (today) keep the 20th; On moves it and says why; C-Corp's Dec 15 shows only with the accountant's OK", async () => {
    const { saveBooksOptionsAction } = await import("@/app/admin/(app)/bookkeeping/books-options-actions");
    const tax = (r: Awaited<ReturnType<typeof reminders>>) => r.filter((x) => x.kind === "sales_tax").map((x) => [x.due, x.label]);
    expect(tax(await reminders(10, "2027-03-15"))).toEqual([["2027-03-20", "NY sales tax return for Dec 2026 - Feb 2027"]]);
    expect((await saveBooksOptionsAction({ booksMoveDueDates: "on", booksGovHolidays: "July 5" }, [])).ok).toBe(false);
    expect((await saveBooksOptionsAction({ booksMoveDueDates: "on", booksGovHolidays: "2027-12-20 Test holiday" }, [])).ok).toBe(true);
    expect(tax(await reminders(10, "2027-03-15"))).toEqual([["2027-03-22", "NY sales tax return for Dec 2026 - Feb 2027, due Monday, March 22 (the 20th is a Saturday)"]]);
    expect(tax(await reminders(10, "2027-12-15"))).toEqual([["2027-12-21", "NY sales tax return for Sep - Nov 2027, due Tuesday, December 21 (the 20th is a holiday)"]]);
    expect((await reminders(5, "2027-12-12")).filter((x) => x.kind === "estimated_tax")).toEqual([]);
    expect((await saveBooksOptionsAction({ booksEstimatedTax: "ccorp" }, [])).message).toContain("tick that the accountant said OK first");
    expect((await saveBooksOptionsAction({ booksEstimatedTax: "ccorp" }, ["booksEstimatedTax"])).ok).toBe(true);
    expect((await reminders(5, "2027-12-12")).filter((x) => x.kind === "estimated_tax").map((x) => x.due)).toEqual(["2027-12-15"]);
  });
});

describe("sales tax periods", () => {
  it("part-quarterly (monthly) only with the accountant's OK; the quarter's return stays", () => {
    expect(salesTaxFrequency({ booksSalesTaxFrequency: "monthly" })).toBe("quarterly");
    expect(salesTaxFrequency({ booksSalesTaxFrequency: "monthly", booksTaxAccountantOk: "yes" })).toBe("monthly");
    const m = salesTaxPeriods(2027, "monthly");
    expect(m).toHaveLength(12);
    expect(m.slice(0, 3).map((p) => [p.label, p.from, p.to, p.due])).toEqual([
      ["Dec 2026 (part-quarterly)", "2026-12-01", "2026-12-31", "2027-01-20"],
      ["Jan 2027 (part-quarterly)", "2027-01-01", "2027-01-31", "2027-02-20"],
      ["Dec 2026 - Feb 2027", "2026-12-01", "2027-02-28", "2027-03-20"],
    ]);
    expect(m.filter((p) => p.kind === "quarterly")).toEqual(salesTaxPeriods(2027));
    expect(salesTaxPeriods(2027, "annual")[0].kind).toBe("annual");
  });
  it("the Tax tab names the return by how often it is filed", () => {
    const page = readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8");
    expect(page).toContain('p.kind === "annual" ? "Annual" : p.kind === "monthly" ? "Part-quarterly (monthly)" : "Quarterly"} return due');
  });
});
