import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Books Spec P2-55 (Dec 3, 2026): worker records for the Owner; off to start; a view that pays nothing. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { addEntry } from "@/lib/books";
import { workerRecords, workerRecordsOn } from "@/lib/books-worker-records";

describe("Books Spec P2-55: worker records", () => {
  it("rate, hours and their value at each log's rate, paid this year, last payment and how", async () => {
    expect(await workerRecordsOn()).toBe(false);
    await saveSetting("booksWorkerRecords", "on");
    expect(await workerRecordsOn()).toBe(true);
    const [u] = await db.insert(schema.adminUsers).values({ name: "Sara Weiss", phone: "+18457770101", role: "secretary", active: true }).returning();
    await db.insert(schema.adminUsers).values({ name: "Nobody", phone: "+18457770102", role: "secretary", active: true });
    await db.insert(schema.staffRates).values({ userId: u.id, hourlyCents: 2000 });
    await db.insert(schema.timeLogs).values([
      { taskId: 1, userId: u.id, startedAt: new Date("2026-03-01T14:00:00Z"), minutes: 90, rateCents: 1800 },
      { taskId: 1, userId: u.id, startedAt: new Date("2026-06-01T14:00:00Z"), minutes: 60, rateCents: 2000 },
      { taskId: 1, userId: u.id, startedAt: new Date("2026-06-02T14:00:00Z"), endedAt: null, minutes: null, rateCents: 2000 },
      { taskId: 1, userId: u.id, startedAt: new Date("2025-12-01T14:00:00Z"), minutes: 600, rateCents: 2000 },
    ]);
    await addEntry({ entryDate: "2026-03-05", kind: "contractor", personName: "sara  weiss", amountCents: 2700, method: "cash" } as never, null);
    await addEntry({ entryDate: "2026-06-05", kind: "contractor", personName: "Sara Weiss", amountCents: 2000, method: "zelle" } as never, null);
    const rows = await workerRecords(2026);
    expect(rows.map((r) => r.name)).toEqual(["Sara Weiss"]);
    expect(rows[0]).toMatchObject({ rateCents: 2000, minutes: 150, loggedValueCents: 2700 + 2000, paidCents: 4700, lastPaid: "2026-06-05" });
    expect(rows[0].methods.sort()).toEqual(["cash", "zelle"]);
  });

  it("pays nothing and is shown to the Owner only", () => {
    expect(readFileSync("src/lib/books-worker-records.ts", "utf8")).not.toMatch(/insert\(|update\(|addEntry/);
    const page = readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8");
    expect(page).toMatch(/workerRecordsOn\(\)\) && \(await \(await import\("@\/lib\/auth"\)\)\.currentStaff\(\)\)\?\.role === "owner"/);
  });
});
