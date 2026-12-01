import { describe, expect, it, vi } from "vitest";

/* Deep audit (Dec 1, 2026): the Orders list's Download CSV carries the page's filters; the Placed By filter (Nov 30,
   10:49 PM ET) was not passed on, so a list filtered to one staff member downloaded every order. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { db, schema } from "@/lib/db";
import { GET } from "@/app/api/admin/orders.csv/route";

describe("Download CSV keeps the Placed By filter", () => {
  it("filtered to one staff member: only that staff member's orders", async () => {
    const [sec] = await db.insert(schema.adminUsers).values({ name: "Csv Secretary", phone: "+18457770193", role: "secretary", active: true }).returning();
    const [c] = await db.insert(schema.customers).values({ name: "Csv Customer" }).returning();
    const base = { status: "CONFIRMED" as const, channel: "POS" as const, customerId: c.id, eventDate: "2027-03-02", pickupDate: "2027-03-03", subtotalCents: 1000 };
    await db.insert(schema.orders).values([
      { ...base, createdByStaffId: sec.id, createdByRole: "secretary", createdByName: "Csv Secretary" },
      { ...base, createdByStaffId: null, createdByRole: "owner", createdByName: null },
      { ...base, channel: "PHONE" as const },
    ]);
    const rows = async (q: string) => (await (await GET(new Request(`http://x/api/admin/orders.csv?status=ALL${q}`))).text()).trim().split("\n").length - 1;
    expect(await rows("")).toBe(3);
    expect(await rows(`&placedBy=staff:${sec.id}`)).toBe(1);
    expect(await rows("&placedBy=owner")).toBe(1);
    expect(await rows("&placedBy=phone")).toBe(1);
  });
});
