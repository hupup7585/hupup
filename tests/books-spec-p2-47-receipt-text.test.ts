import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Books Spec P2-47 (Dec 3, 2026): a pasted receipt's text read as a suggestion a person confirms (Off to start). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { findDate, parseReceiptText, receiptTextOn } from "@/lib/books-receipt-text";

const HOME_DEPOT = `THE HOME DEPOT
1 Route 17 Monroe NY 10950
(845) 555-0100
12/02/26 09:14 AM
STAKES 18IN        4 @ 3.00    12.00
TARP 10X12                     24.98
SUBTOTAL                       36.98
SALES TAX                       3.00
TOTAL                          39.98
VISA XXXX1234                  39.98`;

describe("Books Spec P2-47: receipt text suggestion", () => {
  it("off to start", async () => {
    expect(await receiptTextOn()).toBe(false);
    await saveSetting("booksReceiptText", "on");
    expect(await receiptTextOn()).toBe(true);
  });
  it("finds the store, date, total and sales tax", () => {
    expect(parseReceiptText(HOME_DEPOT)).toEqual({ vendor: "THE HOME DEPOT", date: "2026-12-02", totalCents: 3998, taxCents: 300 });
  });
  it("dates: ISO, month first, month names; impossible dates are skipped", () => {
    expect(findDate("Date 2026-11-30")).toBe("2026-11-30");
    expect(findDate("11/30/2026")).toBe("2026-11-30");
    expect(findDate("Nov 30, 2026")).toBe("2026-11-30");
    expect(findDate("December 3 2026")).toBe("2026-12-03");
    expect(findDate("02/30/2026 then 03/01/2026")).toBe("2026-03-01");
    expect(findDate("no date here")).toBeNull();
  });
  it("amount due wins over a subtotal; no total line: the largest amount; tax never the whole total", () => {
    expect(parseReceiptText("Party Store\nSubtotal 50.00\nAmount Due $1,050.00").totalCents).toBe(105000);
    expect(parseReceiptText("Gas Station\nUnleaded 41.20\nCar wash 10.00").totalCents).toBe(4120);
    expect(parseReceiptText("Shop\nTax 10.00\nTotal 10.00").taxCents).toBeNull();
    expect(parseReceiptText("Shop\nTax exempt 0.00\nTotal 10.00").taxCents).toBeNull();
    expect(parseReceiptText("").totalCents).toBeNull();
  });
  it("never offers a card number as the store", () => {
    expect(parseReceiptText("4111 1111 1111 1111 card\nTotal 5.00").vendor).toBeNull();
  });
  it("the box reads in the browser and saves nothing; the page shows it only while on", () => {
    const box = readFileSync("src/app/admin/(app)/bookkeeping/ReceiptTextBox.tsx", "utf8");
    expect(box).toMatch(/^"use client";/);
    expect(box).not.toMatch(/fetch\(|action=|"use server"/);
    const page = readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8");
    expect(page).toMatch(/\{rtOn && \(\s*<Card title="Paste Receipt Text"/);
    expect(page).toMatch(/id="expense-entry"/);
  });
});
