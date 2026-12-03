import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Item 71 (new plan, Abraham, Dec 2, 2026): the Owner's own reports on the Reports page: a built-in report to start
   from, chosen columns in a chosen order, a status, and who may download it. Built-in reports stay as they are (R5). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

import { getSettings } from "@/lib/settings";
import { REPORTS } from "@/lib/reports";
import { REPORT_COLUMNS, customReportFor, customReports, parseCustomReports, pickColumns } from "@/lib/custom-reports";
import { saveCustomReportsAction, undoCustomReportsAction } from "@/app/admin/(app)/reports/actions";

const st = async () => (await getSettings()) as unknown as Record<string, unknown>;
const one = { id: "r_unpaid", name: "Unpaid bookings", base: "bookings", columns: ["Customer", "Order", "Phone"], status: "PENDING_PAYMENT", roles: ["owner", "secretary"] as ("owner" | "secretary")[], on: true };

describe("Item 71: the Owner's own reports", () => {
  it("the column lists match the built reports", async () => {
    for (const [key, cols] of Object.entries(REPORT_COLUMNS)) {
      const sheets = await REPORTS[key].build({ from: "2999-01-01", to: "2999-01-01" });
      expect(sheets[0].header, key).toEqual(cols);
    }
  });

  it("keeps the chosen columns in the chosen order, and checks who may download", () => {
    expect(pickColumns({ name: "B", header: ["Order", "Status", "Customer", "Phone"], rows: [[1, "x", "Ann", "845"]] }, ["Customer", "Order", "Gone"])).toEqual({ name: "B", header: ["Customer", "Order"], rows: [["Ann", 1]] });
    const s = { customReports: JSON.stringify([one, { ...one, id: "r_off", on: false }, { ...one, id: "bad id" }, { ...one, id: "r_x", base: "constructor" }]) };
    expect(customReports(s).map((r) => r.id)).toEqual(["r_unpaid", "r_off"]);
    expect("report" in (customReportFor("custom-r_unpaid", "secretary", s) ?? {})).toBe(true);
    expect(customReportFor("custom-r_unpaid", "delivery", s)).toMatchObject({ status: 403 });
    expect(customReportFor("custom-r_off", "owner", s)).toMatchObject({ status: 404 });
    expect(customReportFor("bookings", "owner", s)).toBeNull();
    expect(parseCustomReports([{ ...one, roles: [] }])[0].roles).toEqual(["owner"]);
  });

  it("is saved by the Owner with checks, logged, and undone", async () => {
    expect(customReports(await st())).toEqual([]);
    expect((await saveCustomReportsAction([{ ...one, name: " " }])).ok).toBe(false);
    expect((await saveCustomReportsAction([{ ...one, columns: [] }])).ok).toBe(false);
    expect((await saveCustomReportsAction([one])).ok).toBe(true);
    expect(customReports(await st())[0]).toMatchObject({ id: "r_unpaid", columns: ["Customer", "Order", "Phone"] });
    const found = customReportFor("custom-r_unpaid", "owner", await st());
    const sheets = found && "report" in found ? await found.report.build({}) : [];
    expect(sheets[0].header).toEqual(["Customer", "Order", "Phone"]);
    expect((await undoCustomReportsAction()).ok).toBe(true);
    expect(customReports(await st())).toEqual([]);
  });

  it("the download route and the Reports page use them", () => {
    expect(readFileSync("src/app/api/admin/export/[report]/route.ts", "utf8")).toContain("customReportFor(");
    const page = readFileSync("src/app/admin/(app)/reports/page.tsx", "utf8") + readFileSync("src/app/admin/(app)/reports/CustomReportsEditor.tsx", "utf8");
    expect(page).toContain("Undo the Last Change");
    expect(page).toContain("Who May Download It");
  });
});

describe("item 71 audit (Dec 2, 2026): a custom report never saves without a real column", async () => {
  const { cleanCustomReports } = await import("@/lib/custom-reports");
  it("refuses a report whose columns are all unknown", () => {
    const r = cleanCustomReports([{ id: "r_x", name: "X", base: "bookings", columns: ["Nope"], status: "", roles: ["owner"], on: true }]);
    expect(r.error).toMatch(/choose at least one column/);
  });
  it("refuses a repeated id instead of dropping the second report", () => {
    const one = { id: "r_x", name: "X", base: "bookings", columns: ["Order"], status: "", roles: ["owner" as const], on: true };
    expect(cleanCustomReports([one, { ...one, name: "Y" }]).error).toMatch(/could not be read/);
    expect(cleanCustomReports([one]).list).toHaveLength(1);
  });
  it("audit (Dec 3, 2026): a report is never given to the delivery role (Delivery never sees money)", () => {
    const pay = parseCustomReports([{ ...one, id: "r_pay", base: "payments", roles: ["owner", "secretary", "delivery"] as never }])[0];
    expect(pay.roles).toEqual(["owner", "secretary"]);
    expect(customReportFor("custom-r_pay", "delivery", { customReports: [{ ...one, id: "r_pay", base: "payments", roles: ["delivery"] }] })).toMatchObject({ status: 403 });
    expect(parseCustomReports([{ ...one, id: "r_del", base: "deliveries", roles: ["secretary", "delivery"] as never }])[0].roles).toEqual(["owner", "secretary"]);
  });
});
