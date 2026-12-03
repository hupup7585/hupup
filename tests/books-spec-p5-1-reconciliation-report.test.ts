import { describe, expect, it, vi } from "vitest";

/* Books Spec P5-1 (Dec 3, 2026): the reconciliation report (every statement reconciliation in the dates, its lines and
   what was not cleared), Excel or CSV, while statement reconciliation is on. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<object>()), currentStaff: async () => ({ userId: 1, role: "owner", name: "Owner" }) }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { GET } from "@/app/api/admin/books/export/route";

const get = (q: string) => GET(new Request(`http://x/api/admin/books/export?report=reconciliations&${q}`));

describe("Books Spec P5-1: reconciliation report", () => {
  it("off: not downloadable", async () => {
    expect((await get("format=csv")).status).toBe(404);
  });
  it("on: each reconciliation in the dates with its lines and what was not cleared", async () => {
    await saveSetting("booksReconciliation", "on");
    await db.insert(schema.bookReconciliations).values([
      { account: "bank", periodFrom: "2026-10-01", statementDate: "2026-10-31", beginningCents: 100000, endingCents: 125000, linesCents: 25000, differenceCents: 0, snapshot: { lines: [{ id: 7, date: "2026-10-05", description: "Deposit ****1234", cents: 25000, status: "matched" }], uncleared: [{ id: 9, date: "2026-10-30", kind: "expense", cents: 4000, method: "check" }] } },
      { account: "card", periodFrom: "2026-11-01", statementDate: "2026-11-30", beginningCents: 0, endingCents: -5000, linesCents: -5100, differenceCents: 100, adjustmentCents: 100, adjustmentNote: "Bank fee", status: "reopened", reopenReason: "Missed a line", snapshot: { lines: [], uncleared: [] } },
      { account: "bank", periodFrom: "2025-01-01", statementDate: "2025-01-31", beginningCents: 0, endingCents: 0, linesCents: 0, differenceCents: 0, snapshot: { lines: [], uncleared: [] } },
    ] as never);
    const csv = await (await get("from=2026-01-01&to=2026-12-31&format=csv")).text();
    const [recs, lines, notCleared] = csv.split("\n\n");
    expect(recs.split("\n")).toHaveLength(3); // header and the two 2026 reconciliations
    expect(recs).toContain('"2026-10-31","1000","250","1250","0"');
    expect(recs).toContain('"Bank fee","reopened"');
    expect(recs).toContain('"Missed a line"');
    expect(lines).toContain('"2026-10-05","Deposit ****1234","250","matched"');
    expect(notCleared).toContain('"2026-10-30","expense","check","40"');
    expect((await get("from=2026-01-01&to=2026-12-31&format=xlsx")).status).toBe(200);
  });
  it("is linked from Reconciliations Done", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8")).toMatch(/<PlanDownloads report="reconciliations"/);
  });
});
