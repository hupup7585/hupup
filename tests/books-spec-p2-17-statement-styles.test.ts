import { describe, expect, it, vi } from "vitest";

/* Books Spec P2-17 (Dec 3, 2026): balance forward and open item statements; off to start; same balance due. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { balanceForward, customerOpenItems, openItems, parseStyle, stylesOn, type StatementRow } from "@/lib/books-statement-styles";
import { createDoc, statement } from "@/lib/invoices";
import { addEntry } from "@/lib/books";

const rows: StatementRow[] = [
  { date: "2026-10-01", ref: "INV-1", what: "Invoice", cents: 10000, balanceCents: 10000 },
  { date: "2026-10-05", ref: "Payment #1", what: "Payment", cents: -4000, balanceCents: 6000 },
  { date: "2026-11-02", ref: "INV-2", what: "Invoice", cents: 5000, balanceCents: 11000 },
];

describe("Books Spec P2-17: statement styles", () => {
  it("balance forward: the earlier lines become one opening line; the end balance is the same", () => {
    const f = balanceForward(rows, "2026-11-01");
    expect(f).toHaveLength(2);
    expect(f[0]).toMatchObject({ date: "2026-11-01", cents: 6000, balanceCents: 6000 });
    expect(f.at(-1)!.balanceCents).toBe(rows.at(-1)!.balanceCents);
    expect(balanceForward(rows, "2026-09-01")).toEqual(rows);
  });

  it("open item: only invoices still owed, oldest first, with a running total", () => {
    const o = openItems([
      { id: 2, number: "INV-2", issueDate: "2026-11-02", dueDate: "2026-11-16", balanceCents: 5000 },
      { id: 3, number: "INV-3", issueDate: "2026-11-03", dueDate: "2026-11-17", balanceCents: 0 },
      { id: 1, number: "INV-1", issueDate: "2026-10-01", dueDate: "2026-10-15", balanceCents: 6000 },
    ]);
    expect(o.map((r) => r.ref)).toEqual(["INV-1", "INV-2"]);
    expect(o.at(-1)!.balanceCents).toBe(11000);
  });

  it("unknown styles fall back to every transaction", () => {
    expect(parseStyle("x")).toBe("transaction");
    expect(parseStyle("open")).toBe("open");
  });

  it("off to start; on: a real customer's open items total the same as the statement", async () => {
    expect(await stylesOn()).toBe(false);
    await saveSetting("booksStatementStyles", "all");
    expect(await stylesOn()).toBe(true);
    const a = await createDoc({ kind: "invoice", customerName: "Shul", issueDate: "2026-11-01", termsDays: 14, lines: [{ description: "Bounce", qty: 1, unitCents: 20000 }], issue: true } as never, null);
    await createDoc({ kind: "invoice", customerName: "Shul", issueDate: "2026-11-10", termsDays: 14, lines: [{ description: "Slide", qty: 1, unitCents: 15000 }], issue: true } as never, null);
    await addEntry({ entryDate: "2026-11-05", kind: "income", category: "Rentals", amountCents: 20000, method: "cash", invoiceId: a.id } as never, null);
    const open = await customerOpenItems(" shul ");
    expect(open).toHaveLength(1);
    expect(open[0].cents).toBe(15000);
    expect((await statement("Shul")).at(-1)!.balanceCents).toBe(15000);
  });
});
