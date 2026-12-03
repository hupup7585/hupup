import { describe, expect, it, vi } from "vitest";

/* Deep check A-14 (Abraham, Dec 2, 2026, 8:40 PM ET): the short hold while a late payment's items are checked was fixed
   in code (4 minutes). It is now an Admin setting (All Settings, Payments), 4 by default as today. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { claimIfStillFree, lateClaimMinutes } from "@/lib/late-payment";
import { configDef, validateConfig } from "@/lib/config-registry";

describe("A-14: late payment claim minutes", () => {
  it("4 by default; the Owner's value is used; out of range is refused", async () => {
    expect(await lateClaimMinutes()).toBe(4);
    const def = configDef("latePaymentClaimMinutes")!;
    expect(def.mode).toBe("edit");
    expect(validateConfig(def, "0").ok).toBe(false);
    expect(validateConfig(def, "31").ok).toBe(false);
    expect(validateConfig(def, "6").ok).toBe(true);
  });
  it("the claim holds the order that many minutes", async () => {
    await saveSetting("latePaymentClaimMinutes", "7" as never);
    const [o] = await db.insert(schema.orders).values({ status: "CANCELLED", channel: "POS", eventDate: "2030-09-03", pickupDate: "2030-09-03", subtotalCents: 1000 }).returning();
    const [c] = await db.insert(schema.categories).values({ name: "Bounce", sortOrder: 1, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 1000, quantity: 2, active: true }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 1000 });
    const now = new Date("2030-09-01T12:00:00Z");
    expect(await claimIfStillFree(o.id, now)).toBe(true);
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.holdExpiresAt?.getTime()).toBe(now.getTime() + 7 * 60_000);
  });
});
