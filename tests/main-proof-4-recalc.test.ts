import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Main proof 4 (Dec 3, 2026), checklist A328 (Complete Rental Appendix A p34, "Force recalculation of totals: re-run
 * pricing after rule changes"). Switch recalcTotalsOn, Off to start = no button, nothing runs. Owner only; unpaid open
 * orders only; never charges or refunds.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async (address: string | null) => (!address ? { ok: false, reason: "no_address" } : /monroe/i.test(address) ? { ok: true, zone: "Monroe", feeCents: 1500, kind: "area" } : { ok: false, reason: "outside" }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createOrderWithItems } from "@/lib/orders";
import { ensurePriced } from "@/lib/order-pricing";
import { recalcOrderTotals, recalcTotalsOn, RecalcError } from "@/lib/order-recalc";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

const owner = { userId: null, role: "owner" };
let castle = 0;
let n = 0;
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
async function booking(address = "12 Forest Road, Monroe, NY 10950") {
  n++;
  const r = await createOrderWithItems({ items: [{ productId: castle, qty: 1 }], eventDate: "2027-06-15", pickupDate: "2027-06-16", channel: "POS", status: "CONFIRMED", customer: { name: "Recalc", phone: `+1845555${String(8100 + n)}`, address } });
  if (!r.ok) throw new Error(JSON.stringify(r));
  expect(await ensurePriced(r.orderId)).toBe(true);
  return r.orderId;
}

beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Recalc Castles", sortOrder: 1 }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Recalc Castle", priceCents: 20000, quantity: 10, active: true }).returning())[0].id;
});

describe("A328: Recalculate Totals (recalcTotalsOn, Off = today)", () => {
  it("is an Admin switch, Off to start; refused while Off", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).recalcTotalsOn).toBe(false);
    expect(configDef("recalcTotalsOn")).toBeTruthy();
    expect(recalcTotalsOn(SETTING_DEFAULTS as never)).toBe(false);
    const id = await booking();
    await expect(recalcOrderTotals(id, owner)).rejects.toThrow(/turned off/);
  });

  it("On: after a rule change (the sales tax rate), the unpaid order is priced again by today's rules; logged; nothing paid", async () => {
    const id = await booking();
    const before = await get(id);
    expect(before.subtotalCents).toBe(20000);
    const oldRate = (SETTING_DEFAULTS as Record<string, unknown>).salesTaxPercent;
    await saveSetting("salesTaxPercent" as never, "10" as never);
    try {
      expect((await get(id)).taxCents).toBe(before.taxCents); // a rule change alone never rewrites a saved order
      const r = await recalcOrderTotals(id, owner, { recalcTotalsOn: true });
      expect(r.before.totalCents).toBe(before.totalCents);
      const after = await get(id);
      expect(after.taxCents).toBe(Math.round((20000 + after.deliveryFeeCents) * 0.1));
      expect(after.taxCents).not.toBe(before.taxCents);
      expect(after.totalCents).toBe(20000 + after.deliveryFeeCents + after.taxCents);
      expect(after.paidCents).toBe(0);
      expect(r.after.totalCents).toBe(after.totalCents);
      const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.recalculated"));
      expect(log.some((l) => l.entityId === String(id))).toBe(true);
    } finally {
      await saveSetting("salesTaxPercent" as never, oldRate as never);
    }
  });

  it("On: refused for a paid order, a delivered one, and anyone but the Owner; nothing changes", async () => {
    const paid = await booking();
    await db.update(schema.orders).set({ paidCents: 1000 }).where(eq(schema.orders.id, paid));
    await expect(recalcOrderTotals(paid, owner, { recalcTotalsOn: true })).rejects.toThrow(/Payment was already taken/);
    const delivered = await booking();
    await db.update(schema.orders).set({ status: "DELIVERED" }).where(eq(schema.orders.id, delivered));
    await expect(recalcOrderTotals(delivered, owner, { recalcTotalsOn: true })).rejects.toThrow(/delivered, picked up or cancelled/);
    const open = await booking();
    await expect(recalcOrderTotals(open, { userId: 3, role: "secretary" }, { recalcTotalsOn: true })).rejects.toThrow(RecalcError);
  });

  it("On: an order that can't be priced now keeps its old totals and says why", async () => {
    const id = await booking();
    const before = await get(id);
    await db.update(schema.orders).set({ deliveryAddress: "1 Far Away Road, Albany, NY 12207" }).where(eq(schema.orders.id, id));
    await expect(recalcOrderTotals(id, owner, { recalcTotalsOn: true })).rejects.toThrow(/old totals were kept/);
    const after = await get(id);
    expect([after.totalCents, after.taxCents, after.deliveryFeeCents]).toEqual([before.totalCents, before.taxCents, before.deliveryFeeCents]);
  });

  it("the order page shows the button only for the Owner while the switch is on; the action is Owner only", () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain("if (!RC.recalcTotalsOn(");
    expect(page).toContain("data-recalc-totals");
    expect(readFileSync("src/app/admin/(app)/orders/[id]/recalc-actions.ts", "utf8")).toContain('requireStaff(["owner"])');
  });
});
