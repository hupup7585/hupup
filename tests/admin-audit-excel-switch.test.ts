import { describe, expect, it, vi } from "vitest";

/* Admin deep audit (Dec 4, 2026): the Excel download of All Orders (WB-38) is a switch; the button was hidden while Off,
   but the address still gave the file. Off now answers "not found"; the CSV is unchanged. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { saveSetting } from "@/lib/settings";
import { GET } from "@/app/api/admin/orders.csv/route";

const get = (q: string) => GET(new Request(`http://x/api/admin/orders.csv?status=ALL${q}`));

describe("Admin deep audit: the Excel download follows its switch", () => {
  it("Off (default): no Excel file; the CSV still downloads", async () => {
    expect((await get("&format=xlsx")).status).toBe(404);
    const csv = await get("");
    expect(csv.status).toBe(200);
    expect(csv.headers.get("Content-Type") ?? "").toMatch(/csv/);
  });
  it("On: the Excel file", async () => {
    await saveSetting("adminExportExcelOn" as never, true as never, null);
    const x = await get("&format=xlsx");
    expect(x.status).toBe(200);
    expect(x.headers.get("Content-Disposition")).toContain("hupup-orders.xlsx");
  });
});
