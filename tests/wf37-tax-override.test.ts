import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* New plan WF-37 (Website-First p.7 §6; acceptance: "Tax override with reason (taxOverrideOn). Without permission the
   override is refused; with it, a reason is required, and the override and reason are recorded."). Switch Off by
   default = as today. A later item edit keeps the set tax (like the hand price) until Back to the Usual Tax. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
const who = vi.hoisted(() => ({ role: "owner" as string, userId: null as number | null }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: who.userId, role: who.role, name: who.role === "owner" ? "Abraham" : "Leah" }) }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { taxOn } from "@/lib/pricing";
import { recalcSubtotal } from "@/lib/orders";
import { clearTaxOverrideAction, setTaxOverrideAction } from "@/app/admin/(app)/orders/[id]/tax-override-actions";
import { getTaxOverride, setTaxOverride, taxOverrideRefusal } from "@/lib/tax-override";
import { ACTIONS } from "@/lib/permissions";
import { configDef } from "@/lib/config-registry";

let product = 0;
let secretaryId = 0;
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const usualTax = taxOn(21000, "8.125");
async function newOrder(paidCents = 0) {
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2027-01-15", pickupDate: "2027-01-16", subtotalCents: 20000, deliveryFeeCents: 1000, taxPercent: "8.125", taxCents: usualTax, totalCents: 21000 + usualTax, paidCents }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: product, qty: 1, unitPriceCents: 20000 } as never);
  return o.id;
}
const on = async (v: boolean) => {
  await saveSetting("taxOverrideOn" as never, v as never);
  clearSettingsCache();
};
const tick = async (allowed: boolean) => {
  await db.delete(schema.userPermissionOverrides).where(and(eq(schema.userPermissionOverrides.userId, secretaryId), eq(schema.userPermissionOverrides.permission, "action:taxOverride")));
  if (allowed) await db.insert(schema.userPermissionOverrides).values({ userId: secretaryId, permission: "action:taxOverride", allowed: true });
};

beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  product = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 5, active: true }).returning())[0].id;
  secretaryId = (await db.insert(schema.adminUsers).values({ name: "Leah", phone: "+18455550991", role: "secretary" } as never).returning())[0].id;
});
beforeEach(async () => {
  who.role = "owner";
  who.userId = null;
  await on(false);
  await tick(false);
});

describe("switch off (the default) = as today", () => {
  it("is Off, listed in All Settings, and a set is refused with nothing changed", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).taxOverrideOn).toBe(false);
    expect(configDef("taxOverrideOn")).toBeTruthy();
    expect(ACTIONS.find((a) => a.key === "action:taxOverride")?.label).toBe("Change an Order's Sales Tax by Hand");
    const id = await newOrder();
    const r = await setTaxOverrideAction(id, "5.00", false, "Agreed with the customer");
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/turned off/);
    expect((await order(id)).taxCents).toBe(usualTax);
    expect(await getTaxOverride(id)).toBeNull();
  });
});

describe("switch on", () => {
  it("someone without permission (a Secretary without the tick) is refused", async () => {
    await on(true);
    who.role = "secretary";
    who.userId = secretaryId;
    const id = await newOrder();
    const r = await setTaxOverrideAction(id, "5.00", false, "Agreed with the customer");
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Change an Order's Sales Tax by Hand/);
    expect((await order(id)).taxCents).toBe(usualTax);
  });

  it("a reason is required", async () => {
    await on(true);
    const id = await newOrder();
    for (const why of ["", "   ", "ok"]) {
      const r = await setTaxOverrideAction(id, "5.00", false, why);
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/reason/);
    }
    expect((await order(id)).taxCents).toBe(usualTax);
    expect(await getTaxOverride(id)).toBeNull();
  });

  it("with a reason: saved, total moved, logged with before and after, who and why; nothing charged", async () => {
    await on(true);
    const id = await newOrder();
    const r = await setTaxOverrideAction(id, "$5.00", false, "County rate agreed with the accountant");
    expect(r.ok).toBe(true);
    const o = await order(id);
    expect([o.taxCents, o.totalCents, o.paidCents]).toEqual([500, 21500, 0]);
    const [a] = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.tax_override_set"), eq(schema.auditLog.entityId, String(id))));
    expect(a).toMatchObject({ before: { taxCents: usualTax, totalCents: 21000 + usualTax }, after: { taxCents: 500, totalCents: 21500, reason: "County rate agreed with the accountant", by: "Abraham" } });
    const hist = await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, id));
    expect(hist.at(-1)?.reason).toBe(`Sales tax set by hand to $5.00 (was $${(usualTax / 100).toFixed(2)}) by Abraham: County rate agreed with the accountant`);
  });

  it("no sales tax ($0) with a reason; a Secretary with the tick may", async () => {
    await on(true);
    await tick(true);
    who.role = "secretary";
    who.userId = secretaryId;
    const id = await newOrder();
    const r = await setTaxOverrideAction(id, "", true, "Exempt letter on file with the office");
    expect(r.ok).toBe(true);
    const o = await order(id);
    expect([o.taxCents, o.totalCents]).toEqual([0, 21000]);
    expect((await getTaxOverride(id))?.noTax).toBe(true);
  });

  it("a later item edit keeps the set tax (like the hand price); Back to the Usual Tax works it out again and is logged", async () => {
    await on(true);
    const id = await newOrder();
    expect((await setTaxOverrideAction(id, "7.25", false, "Agreed with the customer")).ok).toBe(true);
    await db.insert(schema.orderItems).values({ orderId: id, productId: product, qty: 1, unitPriceCents: 5000 } as never);
    await recalcSubtotal(db as never, id, { itemsEdited: true });
    let o = await order(id);
    expect([o.subtotalCents, o.taxCents, o.totalCents]).toEqual([25000, 725, 26000 + 725]);
    // also with the switch turned off later, taking it back still works
    await on(false);
    const back = await clearTaxOverrideAction(id, "Customer paid the usual tax after all");
    expect(back.ok).toBe(true);
    o = await order(id);
    expect([o.taxCents, o.totalCents]).toEqual([taxOn(26000, "8.125"), 26000 + taxOn(26000, "8.125")]);
    expect(await getTaxOverride(id)).toBeNull();
    const [a] = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.tax_override_removed"), eq(schema.auditLog.entityId, String(id))));
    expect(a).toMatchObject({ before: { taxCents: 725 }, after: { taxCents: taxOn(26000, "8.125") } });
  });

  it("after a payment: the money paid is never changed; only the total (and so the next payment link) moves", async () => {
    await on(true);
    const id = await newOrder(5000);
    expect((await setTaxOverrideAction(id, "0.50", false, "Agreed with the customer")).ok).toBe(true);
    const o = await order(id);
    expect([o.paidCents, o.taxCents, o.totalCents]).toEqual([5000, 50, 21050]);
  });

  it("a Delivery login is always refused, even with the tick", async () => {
    await on(true);
    const [d] = await db.insert(schema.adminUsers).values({ name: "Moshe", phone: "+18455550992", role: "delivery" } as never).returning();
    await db.insert(schema.userPermissionOverrides).values({ userId: d.id, permission: "action:taxOverride", allowed: true });
    const id = await newOrder();
    expect(await taxOverrideRefusal({ userId: d.id, role: "delivery" }, true)).toMatch(/Delivery/);
    const r = await setTaxOverride(id, { cents: 0, noTax: true }, "Trying to change the tax", { userId: d.id, role: "delivery", name: "Moshe" });
    expect(r.ok).toBe(false);
    expect((await order(id)).taxCents).toBe(usualTax);
  });
});
