import { describe, expect, it, vi } from "vitest";

/* Books Spec P5-4 (Dec 3, 2026): an Excel download says the report, when it was made, the period, basis and filters. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<object>()), currentStaff: async () => ({ userId: 1, role: "owner", name: "Owner" }) }));
const sheetsSeen: { name: string; rows: unknown[][] }[][] = [];
vi.mock("@/lib/xlsx", async (orig) => {
  const real = await orig<typeof import("@/lib/xlsx")>();
  return { ...real, buildXlsx: (s: { name: string; rows: unknown[][] }[]) => (sheetsSeen.push(s), real.buildXlsx(s as never)) };
});

import { GET } from "@/app/api/admin/books/export/route";

describe("Books Spec P5-4: export header lines", () => {
  it("About sheet: basis, business and period, report and time, filters", async () => {
    const r = await GET(new Request("http://x/api/admin/books/export?report=pnl&from=2026-01-01&to=2026-11-30&group=quarter&format=xlsx"));
    expect(r.status).toBe(200);
    const about = sheetsSeen.at(-1)!.find((s) => s.name === "About")!;
    const text = about.rows.map((r) => String(r[0]));
    expect(text[0]).toMatch(/^Method: cash basis/);
    expect(text[1]).toMatch(/2026-01-01 to 2026-11-30, made \d{4}-\d{2}-\d{2}$/);
    expect(text[2]).toMatch(/^Report: pnl\. Made .+ \(New York time\)\.$/);
    expect(text[3]).toBe("Filters: group: quarter");
  });

  it("no filters says so; CSV has no header lines", async () => {
    await GET(new Request("http://x/api/admin/books/export?report=pnl&from=2026-01-01&to=2026-11-30"));
    expect(String(sheetsSeen.at(-1)!.find((s) => s.name === "About")!.rows[3][0])).toBe("Filters: none");
    const csv = await (await GET(new Request("http://x/api/admin/books/export?report=pnl&from=2026-01-01&to=2026-11-30&format=csv"))).text();
    expect(csv).not.toMatch(/Filters:|Made .+New York/);
  });
});
