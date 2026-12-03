import { describe, expect, it, vi } from "vitest";

/* Books Spec P2-21 (Dec 3, 2026): one customer account panel; off to start; same numbers as the statement. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { accountPanel, panelOn } from "@/lib/books-account-panel";
import { customerInvoices } from "@/lib/books-statement-styles";
import { createDoc, statement } from "@/lib/invoices";
import { addEntry } from "@/lib/books";

describe("Books Spec P2-21: customer account panel", () => {
  it("pure: totals, oldest due date, days overdue, status", () => {
    const rows = [
      { date: "2026-10-01", ref: "INV-1", what: "Invoice", cents: 10000, balanceCents: 10000 },
      { date: "2026-10-05", ref: "Payment #1", what: "Payment (Cash)", cents: -4000, balanceCents: 6000 },
      { date: "2026-10-06", ref: "CN-1", what: "Credit note", cents: -1000, balanceCents: 5000 },
      { date: "2026-10-07", ref: "Payment #2", what: "Refund (Card)", cents: 500, balanceCents: 5500 },
    ];
    const p = accountPanel(rows, [{ dueDate: "2026-10-15", balanceCents: 5500 }], "2026-10-25");
    expect(p).toEqual({ invoicedCents: 10000, paidCents: 4000, creditCents: 1000, refundCents: 500, balanceCents: 5500, oldestDue: "2026-10-15", daysOverdue: 10, status: "Overdue" });
    expect(accountPanel(rows, [{ dueDate: "2026-10-30", balanceCents: 5500 }], "2026-10-25").status).toBe("Current");
    expect(accountPanel([], [], "2026-10-25").status).toBe("Nothing Owed");
    expect(accountPanel([{ date: "2026-10-01", ref: "P", what: "Payment", cents: -100, balanceCents: -100 }], [], "2026-10-25").status).toBe("Credit Owed to Customer");
  });

  it("off to start; on: a real customer's panel matches the statement", async () => {
    expect(await panelOn()).toBe(false);
    await saveSetting("booksAccountPanel", "on");
    expect(await panelOn()).toBe(true);
    const a = await createDoc({ kind: "invoice", customerName: "Cohen Family", issueDate: "2026-11-01", termsDays: 14, lines: [{ description: "Bounce", qty: 1, unitCents: 20000 }], issue: true } as never, null);
    await addEntry({ entryDate: "2026-11-05", kind: "income", category: "Rentals", amountCents: 5000, method: "cash", invoiceId: a.id } as never, null);
    const p = accountPanel(await statement("Cohen Family"), await customerInvoices("cohen  family"), "2026-12-03");
    expect(p).toMatchObject({ invoicedCents: 20000, paidCents: 5000, balanceCents: 15000, oldestDue: "2026-11-15", daysOverdue: 18, status: "Overdue" });
  });
});
