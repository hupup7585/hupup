import { describe, expect, it, vi } from "vitest";

/* Books Spec P1-4 (Dec 3, 2026): entry stages kept distinct and shown on the Ledger; off to start; read only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { entryStatusOn, entryStatuses } from "@/lib/books-entry-status";

const entry = async (date: string, extra: Record<string, unknown> = {}) =>
  (await db.insert(schema.bookEntries).values({ entryDate: date, kind: "income", amountCents: 1000, ...extra } as never).returning())[0];

describe("Books Spec P1-4: entry status", () => {
  it("off to start", async () => {
    expect(await entryStatusOn()).toBe(false);
    await saveSetting("booksEntryStatus", "on");
    expect(await entryStatusOn()).toBe(true);
  });
  it("posted, corrected and correction, matched, reconciled, month closed", async () => {
    const a = await entry("2026-10-05");
    const b = await entry("2026-10-06");
    const fix = await entry("2026-10-07", { kind: "expense", correctsId: b.id });
    const c = await entry("2026-10-08");
    const d = await entry("2026-11-02");
    const e = await entry("2026-11-03");
    await db.insert(schema.bookBankLines).values([
      { account: "bank", lineDate: "2026-10-09", description: "DEP", amountCents: 1000, status: "matched", matchedEntryIds: [c.id] },
      { account: "bank", lineDate: "2026-11-04", description: "DEP", amountCents: 1000, status: "matched", matchedEntryIds: [d.id] },
    ] as never);
    await db.insert(schema.bookReconciliations).values({ account: "bank", periodFrom: "2026-10-01", statementDate: "2026-10-31", beginningCents: 0, endingCents: 0, linesCents: 0, differenceCents: 0, snapshot: { lines: [], uncleared: [] } } as never);
    await db.insert(schema.bookLocks).values({ month: "2026-10" });
    const before = JSON.stringify(await db.select().from(schema.bookEntries));
    const s = await entryStatuses([a, b, fix, c, d, e]);
    expect(s.get(a.id)).toBe("Month Closed");
    expect(s.get(b.id)).toBe("Corrected, Month Closed");
    expect(s.get(fix.id)).toBe("Correction, Month Closed");
    expect(s.get(c.id)).toBe("Reconciled, Month Closed");
    expect(s.get(d.id)).toBe("Matched to Bank");
    expect(s.get(e.id)).toBe("Posted");
    expect(JSON.stringify(await db.select().from(schema.bookEntries))).toBe(before);
    expect((await entryStatuses([])).size).toBe(0);
  });
  it("the Ledger adds the Status column only with the option on", async () => {
    const { readFileSync } = await import("node:fs");
    const page = readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8");
    expect(page).toMatch(/\.\.\.\(status \? \["Status"\] : \[\]\)/);
    expect(page).toMatch(/data-posting-date>Recorded \{e\.createdAt/); // P1-6: posting date
    expect(page).toMatch(/entryStatusOn\(\)\) \? await ES\.entryStatuses\(entries\) : null/);
  });
});
