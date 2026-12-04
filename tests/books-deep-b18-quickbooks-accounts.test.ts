import { describe, expect, it } from "vitest";
import { parseQbAccounts, qbSplits, quickbooksIif, quickbooksJournalRows } from "@/lib/books-reports";
import type { schema } from "@/lib/db";
import { oldQuickbooksIif } from "./fixtures/old-quickbooks-iif";

/* Books deep check B-18 (Dec 3, 2026): QuickBooks account names. The defaults give a byte-identical IIF to before;
   a changed Delivery account gets its own SPL line; every transaction and the Online journal balance. */
type Entry = typeof schema.bookEntries.$inferSelect;
let id = 0;
const entry = (o: Partial<Entry>): Entry =>
  ({ id: ++id, entryDate: "2027-03-04", kind: "income", category: null, amountCents: 0, taxCents: 0, tipCents: 0, deliveryCents: 0, rentalCents: 0, servicesCents: 0, method: "cash", checkNo: null, party: "Cohen", personName: null, orderId: null, invoiceId: null, billId: null, productId: null, projectId: null, county: null, taxExempt: false, notes: null, ref: null, fileId: null, source: "manual", correctsId: null, ...o }) as Entry;

// a seeded mix of every kind, with tax, tips, delivery and services, cents that do not divide evenly
let seed = 7;
const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
const kinds = ["income", "deposit", "cancellation_fee", "expense", "refund", "processor_fee", "contractor"] as const;
const many = Array.from({ length: 400 }, () => {
  const amount = 1 + rnd(90_000);
  const tax = rnd(3) ? rnd(Math.floor(amount / 10) + 1) : 0;
  const delivery = rnd(2) ? rnd(Math.max(1, amount - tax)) : 0;
  const tip = rnd(4) ? 0 : rnd(Math.max(1, amount - tax - delivery));
  return entry({ kind: kinds[rnd(kinds.length)], amountCents: amount, taxCents: tax, deliveryCents: delivery, tipCents: tip, servicesCents: rnd(5) ? 0 : rnd(500), category: rnd(2) ? "Gas" : null, notes: rnd(3) ? null : "note\twith tab", orderId: rnd(2) ? 10 + rnd(90) : null, party: rnd(2) ? "Cohen" : null, personName: rnd(2) ? "Moshe" : null });
});

describe("QuickBooks account names", () => {
  it("the defaults give byte for byte the same IIF as before", () => {
    expect(quickbooksIif(many)).toBe(oldQuickbooksIif(many));
    expect(quickbooksIif(many, parseQbAccounts("")!)).toBe(oldQuickbooksIif(many));
    expect(quickbooksIif([entry({ amountCents: 813, taxCents: 813 })])).toBe(oldQuickbooksIif([entry({ amountCents: 813, taxCents: 813 })]));
  });

  it("a changed Delivery account gets its own line; every transaction balances", () => {
    const names = parseQbAccounts("Delivery: Delivery Income\nTips: Tips Received\nbank account: Business Checking")!;
    const e = entry({ amountCents: 12_313, taxCents: 813, deliveryCents: 1500, tipCents: 1000 });
    const s = qbSplits(e, names);
    expect(s).toEqual({ bankAccount: "Business Checking", bankCents: 12_313, lines: [{ account: "Rental Income", cents: -9000 }, { account: "Delivery Income", cents: -1500 }, { account: "Tips Received", cents: -1000 }, { account: "Sales Tax Payable", cents: -813 }] });
    const iif = quickbooksIif([e], names).split("\r\n");
    expect(iif.filter((l) => l.startsWith("SPL"))).toHaveLength(4);
    for (const x of many) {
      const t = qbSplits(x, names);
      expect(t.bankCents + t.lines.reduce((n, l) => n + l.cents, 0)).toBe(0);
    }
  });

  it("the Online journal: debits equal credits for each entry", () => {
    const j = quickbooksJournalRows(many, parseQbAccounts("Delivery: Delivery Income")!);
    expect(j.header).toEqual(["Journal No", "Date", "Account", "Debits", "Credits", "Description", "Name"]);
    const by = new Map<string, number>();
    for (const r of j.rows) by.set(String(r[0]), (by.get(String(r[0])) ?? 0) + Math.round(Number(r[3] ?? 0) * 100) - Math.round(Number(r[4] ?? 0) * 100));
    for (const v of by.values()) expect(v === 0).toBe(true);
  });

  it("names are checked: unknown parts or empty names are refused", () => {
    expect(parseQbAccounts("Delivery Income")).toBeNull();
    expect(parseQbAccounts("Rent: X")).toBeNull();
    expect(parseQbAccounts("Delivery: ")).toBeNull();
    expect(parseQbAccounts("Sales tax: NYS Sales Tax")?.["Sales tax"]).toBe("NYS Sales Tax");
  });
});

describe("Books audit Dec 4: the memo shows the order number staff see", () => {
  it("not the internal id", async () => {
    const { orderNumber } = await import("@/lib/order-number");
    const iif = quickbooksIif([{ ...many[0], notes: null, orderId: 42 } as never]);
    expect(iif).toContain(`booking ${orderNumber(42)}`);
    expect(iif).not.toContain("booking 42\t");
  });
});

