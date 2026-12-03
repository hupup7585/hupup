import { describe, expect, it, vi } from "vitest";

/* Payments deep check (Dec 2, 2026) item 2: renewing the payment hold on the phone never cuts a longer hold short
   (Card Approved keep 60 minutes, the watcher's keep, the closing-line hold, a staff extension). In-memory database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { renewPaymentHold } from "@/lib/ivr/flow";

const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
async function order(holdMinutes: number) {
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: day(40), pickupDate: day(41), subtotalCents: 1000, totalCents: 1000, holdExpiresAt: new Date(Date.now() + holdMinutes * 60_000) }).returning();
  return o.id;
}
const hold = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].holdExpiresAt!.getTime();

describe("renewPaymentHold keeps the later end time", () => {
  it("a 60-minute hold stays 60 minutes after a 10-minute renewal", async () => {
    const id = await order(60);
    const before = await hold(id);
    expect(await renewPaymentHold([id], 10)).toEqual([]);
    expect(await hold(id)).toBe(before);
  });
  it("a hold with 2 minutes left is renewed to 10 minutes", async () => {
    const id = await order(2);
    await renewPaymentHold([id], 10);
    const left = (await hold(id)) - Date.now();
    expect(left).toBeGreaterThan(9 * 60_000);
    expect(left).toBeLessThanOrEqual(10 * 60_000 + 1000);
  });
});
