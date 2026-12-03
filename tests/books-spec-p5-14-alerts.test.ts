import { describe, expect, it, vi } from "vitest";

/* Books Spec P5-14 (Dec 3, 2026): the Owner's alerts on Overview; off to start; shown, not sent. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { addEntry } from "@/lib/books";
import { addRecord } from "@/lib/books-records";
import { booksAlerts, parseAlertAmount } from "@/lib/books-alerts";

describe("Books Spec P5-14: alerts", () => {
  it("parses the amount", () => {
    expect(parseAlertAmount("")).toBeNull();
    expect(parseAlertAmount("$1,000.50")).toBe(100050);
    expect(parseAlertAmount("abc")).toBeNull();
    expect(parseAlertAmount("0")).toBeNull();
  });

  it("off to start; on: large expenses, bills, refunds, failed refunds and vendor details entered again, last 7 days", async () => {
    expect(await booksAlerts("2026-12-03")).toBeNull();
    await saveSetting("booksAlertsOver", "1000");
    await addEntry({ entryDate: "2026-12-01", kind: "expense", category: "Equipment", party: "Tent Co", amountCents: 250000, method: "cash" } as never, null);
    await addEntry({ entryDate: "2026-12-02", kind: "expense", category: "Fuel", amountCents: 5000, method: "cash" } as never, null);
    await addEntry({ entryDate: "2026-11-01", kind: "expense", category: "Equipment", amountCents: 900000, method: "cash" } as never, null);
    await addEntry({ entryDate: "2026-12-02", kind: "refund", category: "Rentals", amountCents: 150000, method: "cash" } as never, null);
    await db.insert(schema.bookBills).values({ vendor: "Insurance Co", billDate: "2026-12-02", dueDate: "2026-12-20", amountCents: 300000 });
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-12-10", pickupDate: "2026-12-10", subtotalCents: 1000, totalCents: 1000, paidCents: 1000 }).returning();
    await db.insert(schema.orderRefunds).values({ orderId: o.id, amountCents: 1000, status: "failed", source: "admin", provider: "sola", createdAt: new Date("2026-12-02T15:00:00Z") } as never);
    await addRecord({ kind: "vendor", title: "Tent Co", details: { terms: "Net 30" }, userId: null });
    await addRecord({ kind: "vendor", title: "tent co ", details: { terms: "Pay now by wire" }, userId: null });
    const a = (await booksAlerts("2026-12-03"))!;
    expect(a.map((x) => x.kind).sort()).toEqual(["bill", "expense", "refund", "refund_failed", "vendor"]);
    expect(a.find((x) => x.kind === "expense")).toMatchObject({ label: "Large expense: Tent Co", cents: 250000 });
  });

  it("shown to the Owner only; nothing is sent", () => {
    expect(readFileSync("src/lib/books-alerts.ts", "utf8")).not.toMatch(/sendEmail|sendSms|insert\(|update\(/);
    expect(readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8")).toMatch(/async function BooksAlerts[\s\S]{0,200}role !== "owner"\) return null/);
  });
});
