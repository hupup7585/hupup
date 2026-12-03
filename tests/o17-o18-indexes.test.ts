import { describe, expect, it } from "vitest";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { createMemoryDb } from "./helpers/memory-db";
import * as schema from "@/lib/db/schema";

/* O-17 (deep check, Dec 2, 2026): every index the migrations make is also in schema.ts (and the other way), so a
   generated migration can never drop one by mistake. O-18: the new lookup indexes, and the database refuses the same
   automatic payment booked twice on an order. */
describe("schema.ts and the migrations agree on indexes", () => {
  it("same index names on both sides", async () => {
    const m = await createMemoryDb();
    const inDb = (await m.client.query<{ indexname: string }>(`SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`)).rows.map((r) => r.indexname);
    const constraints = new Set((await m.client.query<{ conname: string }>(`SELECT conname FROM pg_constraint`)).rows.map((r) => r.conname));
    const inSchema = new Set<string>();
    for (const v of Object.values(schema)) if (v instanceof PgTable) for (const i of getTableConfig(v).indexes) inSchema.add(i.config.name!);
    // Made by a migration but not yet declared in schema.ts (Website's 0121 and Books' 0131, Dec 3, 2026): reported to
    // their sections to add to schema.ts; any NEW index missing from schema.ts still fails here
    const KNOWN_MISSING = new Set(["held_emails_due_idx", "refund_requests_status_idx", "stock_blocks_product_dates_idx", "product_prices_product_idx"]); // the last two: Admin 0137/0138; Admin to add them to schema.ts
    expect(inDb.filter((n) => !inSchema.has(n) && !constraints.has(n) && !KNOWN_MISSING.has(n))).toEqual([]);
    expect([...inSchema].filter((n) => !inDb.includes(n))).toEqual([]);
    for (const n of ["orders_customer_idx", "orders_pickup_date_idx", "book_entries_ref_idx", "book_entries_auto_payment_once"]) expect(inDb).toContain(n);
  }, 60_000);
  it("the same automatic payment cannot be booked twice on one order (manual and other refs still can)", async () => {
    const m = await createMemoryDb();
    const [o] = await m.db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-01-10", pickupDate: "2027-01-11", subtotalCents: 1000, totalCents: 1000 }).returning();
    const row = { entryDate: "2027-01-05", kind: "income", category: "Bookings", amountCents: 1000, method: "card", orderId: o.id, ref: "sola-123", source: "auto" } as never;
    await m.db.insert(schema.bookEntries).values(row);
    await expect(m.db.insert(schema.bookEntries).values(row)).rejects.toThrow();
    await m.db.insert(schema.bookEntries).values({ ...(row as object), ref: "sola-124" } as never);
    await m.db.insert(schema.bookEntries).values({ ...(row as object), source: "manual" } as never);
  }, 60_000);
});
