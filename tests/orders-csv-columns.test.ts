import { describe, expect, it, vi } from "vitest";

/* Settings plan, step 4: the Orders CSV columns, a switch (tick) per column on the Orders page (Owner only). An unticked
   column is left out of Download CSV; the Order column always stays. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const who = { role: "owner" as string };
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  currentStaff: async () => ({ userId: 1, role: who.role, name: "T" }),
  requireOwner: async () => {
    if (who.role !== "owner") throw new Error("Owner only");
    return { userId: 1, role: "owner", name: "T" };
  },
}));
vi.mock("next/navigation", () => ({ redirect: () => undefined, notFound: () => undefined }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

import { readFileSync } from "node:fs";
import { ORDERS_CSV_COLUMNS, csvColumnsOff, keepOnColumns } from "@/lib/orders-csv";
import { clearSettingsCache, getSettings } from "@/lib/settings";
import { saveCsvColumnsAction } from "@/app/admin/(app)/orders/csv-actions";
import { GET } from "@/app/api/admin/orders.csv/route";

const header = async () => (await (await GET(new Request("http://x/api/admin/orders.csv"))).text()).split("\n")[0];

describe("Orders CSV columns", () => {
  it("all 18 columns are on to start", async () => {
    expect(ORDERS_CSV_COLUMNS).toHaveLength(18);
    expect(csvColumnsOff("")).toEqual(new Set());
    expect(await header()).toBe(ORDERS_CSV_COLUMNS.map((c) => `"${c}"`).join(","));
  });

  it("unticked columns are left out of the next download; the Order column always stays", async () => {
    const f = new FormData();
    for (const c of ORDERS_CSV_COLUMNS) if (!["Card last 4", "Notes", "Order"].includes(c)) f.append("col", c);
    await saveCsvColumnsAction(f);
    clearSettingsCache();
    expect((await getSettings()).ordersCsvColumnsOff).toBe("Card last 4\nNotes");
    const h = await header();
    expect(h.startsWith('"Order","Status"')).toBe(true);
    expect(h).not.toContain("Card last 4");
    expect(h).not.toContain("Notes");
    expect(h.split(",")).toHaveLength(16);
    expect(keepOnColumns(["a", "b", "c"], new Set(["Status"]))).toEqual(["a", "c"]);
    expect(csvColumnsOff("Order\nNotes\nNot a column")).toEqual(new Set(["Notes"]));
  });

  it("only the Owner can change them; the box shows only to the Owner", async () => {
    who.role = "secretary";
    await expect(saveCsvColumnsAction(new FormData())).rejects.toThrow();
    who.role = "owner";
    const page = readFileSync("src/app/admin/(app)/orders/page.tsx", "utf8");
    expect(page).toContain('staff.role === "owner" ? csvColumnsOff');
    expect(page).toContain("data-csv-columns");
  });
});
