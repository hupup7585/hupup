import { describe, expect, it, vi } from "vitest";

/* Website-First p8 (Books plan B10, N15; Dec 3, 2026): the plan reports download as Excel or CSV, with permission. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const who = vi.hoisted(() => ({ s: { userId: null as number | null, role: "owner", name: "Owner", phone: "" } as { userId: number | null; role: string; name: string; phone: string } | null }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => who.s }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { GET } from "@/app/api/admin/books/export/route";
import { PLAN_REPORTS } from "@/lib/books-plan-exports";

const get = (q: string) => GET(new Request(`http://x/api/admin/books/export?${q}`));

describe("Books plan B10: plan report downloads", () => {
  it("turned off: not downloadable", async () => {
    for (const r of PLAN_REPORTS) expect((await get(`report=${r}&format=csv`)).status).toBe(404);
  });
  it("turned on: Excel and CSV for each; never a QuickBooks file", async () => {
    for (const k of ["booksMoneyExceptions", "booksUnitValues", "booksBusinessReports", "booksRptCustomers", "booksRptTowns", "booksRptStaff", "booksRptItems", "booksRptExpected", "booksRptOverpaid", "booksRptOverdue", "booksRptFeesTips", "booksRptYearCompare", "booksRptJobCost", "booksRptKpi", "booksRptTelecom", "booksRptRouteCost", "booksReconciliation", "booksProfitBy", "booksRptPay", "booksRptInventory", "booksPoExport", "booksTaxOverrideFlag", "booksRptFulfillment"] as const) await saveSetting(k, "on");
    await saveSetting("booksIncomeByCategory", "Bounce Houses: Bounce House Income");
    await saveSetting("booksRptVendors", "vendor"); // Books #7 (Dec 4, 2026)
    for (const r of PLAN_REPORTS) {
      const csv = await get(`report=${r}&from=2026-11-01&to=2026-11-30&format=csv`);
      expect(csv.status, r).toBe(200);
      expect(csv.headers.get("Content-Type")).toMatch(/text\/csv/);
      const x = await get(`report=${r}&from=2026-11-01&to=2026-11-30&format=xlsx`);
      expect(x.status, r).toBe(200);
      expect((await get(`report=${r}&format=iif`)).status).toBe(400);
    }
    const logged = await db.select().from(schema.auditLog);
    expect(logged.some((l) => l.action === "report.downloaded" && l.entityId === "books:utilization")).toBe(true);
  });
  it("a Driver (no Books) is refused", async () => {
    const [d] = await db.insert(schema.adminUsers).values({ name: "Driver", phone: "+18455550399", role: "delivery" }).returning();
    who.s = { userId: d.id, role: "delivery", name: "Driver", phone: "" };
    expect((await get("report=utilization&format=csv")).status).toBe(403);
  });
});
