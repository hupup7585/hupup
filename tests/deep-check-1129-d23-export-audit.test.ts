import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29 08:58 D23: a report download (here the Secretary's Customers export) leaves one Activity log line;
   before the fix it left none (only the backup and Directory downloads did). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ userId: 7, role: "secretary" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { GET } from "@/app/api/admin/export/[report]/route";

describe("D23: report downloads are logged", () => {
  it("the customers report, as CSV: one 'report.downloaded' line by that staff member", async () => {
    const r = await GET(new Request("https://x.test/api/admin/export/customers?format=csv"), { params: Promise.resolve({ report: "customers" }) });
    expect(r.status).toBe(200);
    const rows = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "report.downloaded"));
    expect(rows).toHaveLength(1);
    expect(rows[0].userId).toBe(7);
  });
});
