import { describe, expect, it, vi } from "vitest";

/* Books deep audit (Dec 3, 2026): two long lines that start with the same 40 letters got one key, so a year-end step was
   dropped and one chargeback proof tick ticked both. Now each line has its own key; a line that was alone keeps its key. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { labelKey, labelKeys } from "@/lib/books-list-parse";
import { yearCloseSteps } from "@/lib/books-year-close";
import { evidenceList } from "@/lib/books-chargeback-cases";

const jan = "Accountant has reviewed every single receipt for January";
const feb = "Accountant has reviewed every single receipt for February";

describe("Books audit: one key per line", () => {
  it("labelKeys: unique lines keep labelKey; a shared start gets _2", () => {
    expect(labelKey(jan)).toBe(labelKey(feb));
    expect(labelKeys(["Short one", jan, feb])).toEqual([labelKey("Short one"), labelKey(jan), `${labelKey(jan)}_2`]);
    expect(labelKeys(["x"], [labelKey("x")])).toEqual([`${labelKey("x")}_2`]);
  });

  it("year end: both long steps are on the checklist", async () => {
    await saveSetting("booksYearCloseExtra", `${jan}\n${feb}`);
    const own = (await yearCloseSteps()).filter((s) => s.own);
    expect(own.map((s) => s.label)).toEqual([jan, feb]);
    expect(new Set(own.map((s) => s.key)).size).toBe(2);
  });

  it("chargeback proof: both long lines have their own tick; a built-in line keeps its key", async () => {
    await saveSetting("booksChargebackEvidence", `${jan}\n${feb}\nPayment Receipt`);
    const list = await evidenceList();
    expect(list.map(([k]) => k)).toEqual([labelKey(jan), `${labelKey(jan)}_2`, "receipt"]);
  });
});
