import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/* Books Spec P2-11 (Dec 3, 2026): quotes good until their due date; never expire to start. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { createDoc, quoteExpiryOn, quoteToInvoice } from "@/lib/invoices";

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-03T17:00:00Z"));
});
afterAll(() => vi.useRealTimers());

const quote = (issueDate: string, termsDays: number) =>
  createDoc({ kind: "quote", customerName: "Shul", issueDate, termsDays, lines: [{ description: "Bounce", qty: 1, unitCents: 20000 }], issue: true } as never, null);

describe("Books Spec P2-11: quotes expire", () => {
  it("off to start: an old quote still becomes an invoice", async () => {
    expect(await quoteExpiryOn()).toBe(false);
    const q = await quote("2026-10-01", 14);
    expect(q.dueDate < "2026-12-03").toBe(true);
    await expect(quoteToInvoice(q.id, null)).resolves.toBeTruthy();
  });
  it("on: an expired quote does not become an invoice; a current one does", async () => {
    await saveSetting("booksQuoteExpiry", "dueDate");
    const old = await quote("2026-10-01", 14);
    await expect(quoteToInvoice(old.id, null)).rejects.toThrow(/expired on 2026-10-15/);
    const fresh = await quote("2026-12-01", 14);
    await expect(quoteToInvoice(fresh.id, null)).resolves.toBeTruthy();
  });
});
