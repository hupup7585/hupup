import { describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 2:58 PM: Admin links with odd values gave a 500.
   V9 (U11 / T24 rest): Bookkeeping export and print took 2026-02-31 / 2026-13-45 as dates.
   V10: /admin/orders?from=2026-13-45 (the abandoned-cart count skipped the filter clean-up).
   V19: Inbox Sent with p=1e20 (an offset past what the database takes). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ userId: null, role: "owner" }), requireBooks: async () => ({ userId: null, role: "owner" }) }));
vi.mock("@/lib/books", async (orig) => ({ ...(await orig<typeof import("@/lib/books")>()), canUseBooks: async () => true, requireBooks: async () => ({ userId: null, role: "owner" }) }));

import { GET } from "@/app/api/admin/books/export/route";
import PrintReport from "@/app/admin/(app)/bookkeeping/print/page";
import { abandonedCartCount } from "@/lib/admin-queries";
import { listSent, safePage } from "@/lib/inbox-folders";

describe("V9 / V10 / V19 odd link values", () => {
  it("V9 export with from=2026-02-31 and to=2026-13-45: a file, not a 500", async () => {
    const r = await GET(new Request("https://x/api/admin/books/export?report=ledger&from=2026-02-31&to=2026-13-45&format=csv"));
    expect(r.status).toBe(200);
  });
  it("V9 print page with impossible dates renders", async () => {
    await expect(PrintReport({ searchParams: Promise.resolve({ report: "pnl", from: "2026-02-31", to: "2026-13-45" }) })).resolves.toBeTruthy();
  });
  it("V10 abandoned-cart count with from=2026-13-45 is a number", async () => {
    expect(await abandonedCartCount({ from: "2026-13-45", to: "2026-02-31" })).toBe(0);
  });
  it("V19 Inbox Sent with p=1e20 lists nothing instead of failing", async () => {
    expect(safePage("1e20")).toBe(100_000);
    expect(safePage("abc")).toBe(1);
    expect(safePage("2.5")).toBe(2);
    const r = await listSent({ page: Number("1e20") });
    expect(r.rows).toEqual([]);
  });
});
