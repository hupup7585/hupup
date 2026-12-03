import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* New plan item 58 (Abraham, Dec 2, 2026; "It should work even they have questions"): the Owner sets an order's
   rentals amount by hand with a reason, behind a switch that is OFF by default. Open questions (rentals or whole
   total; before or after payment; what customers see) are built with the safest choice: rentals only, tax still added,
   only before any payment, no new customer words. Never charges or refunds. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
const who = vi.hoisted(() => ({ role: "owner" as string }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: who.role, name: "Abraham", phone: "+18455550100" }) }));

import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache, getSettings, saveSetting } from "@/lib/settings";
import { taxOn } from "@/lib/pricing";
import { refreshOrderTotals } from "@/lib/orders";
import { clearHandPriceAction, setHandPriceAction } from "@/app/admin/(app)/orders/[id]/hand-price-actions";
import { parseHandAmount } from "@/lib/hand-price";

let product = 0;
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
async function newOrder(paidCents = 0) {
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2026-12-15", pickupDate: "2026-12-16", subtotalCents: 20000, deliveryFeeCents: 1000, taxPercent: "8.125", taxCents: taxOn(21000, "8.125"), totalCents: 21000 + taxOn(21000, "8.125"), paidCents }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: product, qty: 1, unitPriceCents: 20000 } as never);
  return o.id;
}
const on = async (v: boolean) => {
  await saveSetting("handPriceOn" as never, v as never);
  clearSettingsCache();
};

beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  product = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 3, active: true }).returning())[0].id;
});
beforeEach(async () => {
  who.role = "owner";
  await on(false);
});

describe("off by default (R5)", () => {
  it("the switch starts off and the action refuses", async () => {
    expect(SETTING_DEFAULTS.handPriceOn).toBe(false);
    const id = await newOrder();
    const r = await setHandPriceAction(id, "150", "Regular customer, agreed price");
    expect(r.ok).toBe(false);
    expect((await order(id)).subtotalCents).toBe(20000);
  });
});

describe("switched on", () => {
  it("sets the rentals amount; delivery and sales tax are added as usual; logged with the reason", async () => {
    await on(true);
    const id = await newOrder();
    const r = await setHandPriceAction(id, "$150.00", "Regular customer, agreed price");
    expect(r.ok).toBe(true);
    const o = await order(id);
    expect([o.subtotalCents, o.deliveryFeeCents, o.taxCents, o.totalCents]).toEqual([15000, 1000, taxOn(16000, "8.125"), 16000 + taxOn(16000, "8.125")]);
    expect([o.handPriceCents, o.handPriceReason, o.handPriceBy]).toEqual([15000, "Regular customer, agreed price", "Abraham"]);
    expect(o.paidCents).toBe(0); // nothing charged
    // the order's Status History shows it too (Dec 2 audit)
    const hist = await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, id));
    expect(hist.at(-1)?.reason).toBe("Rentals set by hand to $150.00 (was $200.00) by Abraham: Regular customer, agreed price");
    const [a] = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.hand_price_set"));
    expect(a).toMatchObject({ entityId: String(id), before: { rentalsCents: 20000 }, after: { rentalsCents: 15000, reason: "Regular customer, agreed price" } });
  });
  it("the hand price stays when the order's total is worked out again", async () => {
    await on(true);
    const id = await newOrder();
    await setHandPriceAction(id, "99.50", "Price agreed on the phone");
    await refreshOrderTotals(id);
    expect((await order(id)).subtotalCents).toBe(9950);
  });
  it("the pay page adds up to the new total, lower or higher than the items (Dec 2 audit)", async () => {
    await on(true);
    const { getOrderWithItems } = await import("@/lib/orders");
    const { payBreakdown } = await import("@/lib/pay-breakdown");
    for (const amount of ["99.50", "350"]) {
      const id = await newOrder();
      await setHandPriceAction(id, amount, "Price agreed on the phone");
      const full = (await getOrderWithItems(id))!;
      const b = payBreakdown([full as never]);
      expect(b.totalDueCents).toBe(full.order.totalCents);
      expect(b.days[0].lines.some((l) => l.label === "Rentals")).toBe(true); // the line the pay page already uses, no new words
    }
  });
  it("back to the usual price", async () => {
    await on(true);
    const id = await newOrder();
    await setHandPriceAction(id, "150", "Regular customer, agreed price");
    expect((await clearHandPriceAction(id)).ok).toBe(true);
    const o = await order(id);
    expect([o.subtotalCents, o.handPriceCents]).toEqual([20000, null]);
    expect((await clearHandPriceAction(id)).ok).toBe(false);
  });
  it("refused: no reason, a bad amount, after a payment, a non-Owner, an order with no items", async () => {
    await on(true);
    const id = await newOrder();
    expect((await setHandPriceAction(id, "150", "")).ok).toBe(false);
    expect((await setHandPriceAction(id, "-5", "Some reason here")).ok).toBe(false);
    expect((await setHandPriceAction(id, "abc", "Some reason here")).ok).toBe(false);
    const paid = await newOrder(5000);
    const r = await setHandPriceAction(paid, "150", "Some reason here");
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/payment was made/);
    who.role = "secretary";
    expect((await setHandPriceAction(id, "150", "Some reason here")).ok).toBe(false);
    who.role = "owner";
    const [bare] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2026-12-15", pickupDate: "2026-12-15", subtotalCents: 12500, totalCents: 12500 }).returning();
    expect((await setHandPriceAction(bare.id, "100", "Some reason here")).ok).toBe(false);
    expect((await order(bare.id)).subtotalCents).toBe(12500);
  });
  it("amounts", () => {
    expect(parseHandAmount("1,250.50")).toBe(125050);
    expect(parseHandAmount("0")).toBe(0);
    expect(parseHandAmount("1.234")).toBeNull();
  });
});

describe("screens", () => {
  it("switch turned off later: a new price is refused, but the order can still go back to the usual price (Dec 3 audit)", async () => {
    await on(true);
    const id = await newOrder();
    expect((await setHandPriceAction(id, "150", "Regular customer, agreed price")).ok).toBe(true);
    await on(false);
    expect((await setHandPriceAction(id, "120", "Another agreed price")).ok).toBe(false);
    expect((await order(id)).handPriceCents).toBe(15000);
    expect((await clearHandPriceAction(id)).ok).toBe(true);
    const o = await order(id);
    expect([o.subtotalCents, o.handPriceCents]).toEqual([20000, null]);
    // nothing to go back from: refused, nothing changes
    expect((await clearHandPriceAction(id)).ok).toBe(false);
  });
  it("the box is Owner only and shows only while the switch is on; the switch is on General Settings", () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain('staff.role === "owner" && (await (async () => {\n          // Price by hand');
    expect(page).toContain("if (!on && o.handPriceCents === null) return null;");
    // with the switch off, an order priced by hand keeps only Back to the Usual Price (Dec 3 audit)
    expect(readFileSync("src/app/admin/(app)/orders/[id]/HandPricePanel.tsx", "utf8")).toContain("data-hand-price-switch-off");
    expect(readFileSync("src/app/admin/(app)/settings/page.tsx", "utf8")).toContain('name="handPriceOn"');
    // the Owner is told that items added later do not change a price set by hand (Dec 2 audit)
    expect(readFileSync("src/app/admin/(app)/orders/[id]/HandPricePanel.tsx", "utf8")).toContain("adding or removing items does not change it");
    void getSettings;
  });
});
