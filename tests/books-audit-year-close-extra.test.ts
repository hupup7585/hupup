import { describe, expect, it, vi } from "vitest";

/* Books deep audit (Dec 3, 2026; new plan rules R1 and R7): the Owner can add their own year-end close steps in Books
   Options; the five steps always stay; every step must be ticked to close the year. Empty keeps today's five. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import * as Y from "@/lib/books-year-close";
import { BOOKS_OPTIONS } from "@/lib/books-options";

const five = Y.YEAR_CLOSE_STEPS.map((s) => s.key) as string[];

describe("Books audit: year-end extra steps", () => {
  it("empty: the same five steps as today", async () => {
    expect((await Y.yearCloseSteps()).map((s) => s.key)).toEqual(five);
  });

  it("the Owner's steps come after the five and must be ticked too; the five cannot be removed", async () => {
    await saveSetting("booksYearCloseExtra", "Accountant has the reports\nInventory counted\ninventory counted");
    const steps = await Y.yearCloseSteps();
    expect(steps.slice(0, 5).map((s) => s.key)).toEqual(five);
    expect(steps.slice(5).map((s) => s.label)).toEqual(["Accountant has the reports", "Inventory counted"]);
    const own = steps.slice(5).map((s) => s.key);
    await expect(Y.closeYear(2027, five, null, "2028-01-15")).rejects.toThrow(/Still to tick: Accountant has the reports; Inventory counted/);
    await expect(Y.closeYear(2027, own, null, "2028-01-15")).rejects.toThrow(/Tick every step first/);
    expect(await Y.closeYear(2027, [...five, ...own], null, "2028-01-15")).toBe(12);
  });

  it("the field checks its lines (up to 10, no card numbers)", () => {
    const o = BOOKS_OPTIONS.find((x) => x.key === "booksYearCloseExtra")!;
    expect(o.text!.check!("")).toBeNull();
    expect(o.text!.check!(Array.from({ length: 11 }, (_, i) => `Step ${i}`).join("\n"))).toMatch(/Up to 10/);
    expect(o.text!.check!("4111 1111 1111 1111")).toMatch(/card/);
  });
});
