import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Q70 (Abraham, Dec 1, 2026, 10:32 PM ET): cancelled orders are hidden from the default lists, never deleted; a "Show
   Cancelled" filter brings them back. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { db, schema } from "@/lib/db";
import { hiddenCancelledCount, listOrders } from "@/lib/admin-queries";

const ids: Record<string, number> = {};
beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ name: "Hc Person", phone: "+18455550199" }).returning();
  const add = async (k: string, v: Partial<typeof schema.orders.$inferInsert>) => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2026-12-06", pickupDate: "2026-12-07", subtotalCents: 100, deliveryAddress: "x", customerId: c.id, ...v }).returning();
    ids[k] = o.id;
  };
  await add("live", {});
  await add("cancelled", { status: "CANCELLED" });
  await add("abandoned", { status: "CANCELLED", customerId: null });
});

describe("cancelled orders", () => {
  it("are left out of the default list, and counted as not shown", async () => {
    expect((await listOrders({ status: "ALL" })).map((o) => o.id)).toEqual([ids.live]);
    expect(await hiddenCancelledCount({})).toBe(1);
  });
  it("Show Cancelled brings them back (abandoned carts stay hidden)", async () => {
    expect((await listOrders({ status: "ALL", showCancelled: true })).map((o) => o.id).sort()).toEqual([ids.live, ids.cancelled].sort());
  });
  it("a search finds them, and choosing Cancelled shows them", async () => {
    expect((await listOrders({ status: "ALL", q: "Hc Person" })).map((o) => o.id).sort()).toEqual([ids.live, ids.cancelled].sort());
    expect((await listOrders({ status: "CANCELLED" })).map((o) => o.id).sort()).toEqual([ids.cancelled, ids.abandoned].sort());
  });
  it("are never deleted", async () => {
    expect(await db.select().from(schema.orders)).toHaveLength(3);
  });
  it("the Orders page has the Show Cancelled tick, and Download CSV follows it", () => {
    const page = readFileSync("src/app/admin/(app)/orders/page.tsx", "utf8");
    expect(page).toContain('name="cancelled" value="1"');
    expect(page).toContain("Show Cancelled");
    expect(readFileSync("src/app/api/admin/orders.csv/route.ts", "utf8")).toContain('showCancelled: u.searchParams.get("cancelled") === "1"');
  });
});
