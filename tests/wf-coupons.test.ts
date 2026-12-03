import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* New plan WF-6-8 (Dec 3, 2026): coupon codes the Owner sets, applied by staff through Add Discount, behind the
 * switch couponsOn (default Off). The amount comes from the Owner's list; the code is kept in the order history. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { checkCoupons, findCoupon, parseCoupons } from "@/lib/coupons";
import { discountBoxProps, listDiscounts } from "@/lib/order-discounts";
import { addDiscountAction } from "@/app/admin/(app)/orders/[id]/discount-actions";

let productId = 0;
let customerId = 0;
const SUB = 20000;
async function order() {
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "PENDING_PAYMENT", channel: "POS", customerId, eventDate: "2027-07-19", pickupDate: "2027-07-20", deliveryAddress: "12 Forest Road, Monroe, NY 10950", subtotalCents: SUB, deliveryFeeCents: 1000, deliveryZone: "area", taxPercent: "8.125", taxCents: 0, totalCents: SUB + 1000, holdExpiresAt: new Date(Date.now() + 3600_000) })
    .returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId, qty: 1, unitPriceCents: SUB });
  return o.id;
}
const add = (id: number, coupon: string, extra: Record<string, unknown> = {}) => addDiscountAction(id, { type: "amount", value: "", lineId: "order", afterDelivery: false, reason: "", coupon, ...extra });

beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ name: "Test Customer", phone: "+18455550990" }).returning();
  customerId = c.id;
  const [cat] = await db.insert(schema.categories).values({ name: "Jumping balloons" }).returning();
  productId = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: SUB, quantity: 5 }).returning())[0].id;
});

describe("the Owner's coupon list", () => {
  it("reads one code a line, with dollars or percent and an optional last day", () => {
    const r = parseCoupons("summer10 = 10%\nWELCOME = $25 until 2027-08-31\n\n");
    expect(r.problem).toBeNull();
    expect(r.coupons).toEqual([
      { code: "SUMMER10", type: "percent", value: "10", until: null },
      { code: "WELCOME", type: "amount", value: "25", until: "2027-08-31" },
    ]);
  });
  it("refuses a line it cannot read, a code twice, a bad percent or date", () => {
    expect(checkCoupons("")).toBeNull();
    expect(checkCoupons("SUMMER10 10%")).toMatch(/Line 1/);
    expect(checkCoupons("A1B = 5%\na1b = $3")).toMatch(/listed twice/);
    expect(checkCoupons("BIG = 150%")).toMatch(/at most 100/);
    expect(checkCoupons("OLD = $5 until 2027-02-31")).toMatch(/not a real date/);
    expect(checkCoupons("OLD = $5 until 2027-13-45")).toMatch(/not a real date/);
  });
  it("finds a code only while the switch is on and before its last day", () => {
    const s = { couponsOn: true, couponCodes: "WELCOME = $25 until 2027-08-31" };
    expect(findCoupon({ ...s, couponsOn: false }, "welcome", "2027-07-01")).toMatchObject({ ok: false, message: expect.stringMatching(/Coupons are off/) });
    expect(findCoupon(s, " welcome ", "2027-08-31")).toMatchObject({ ok: true, coupon: { code: "WELCOME" } });
    expect(findCoupon(s, "WELCOME", "2027-09-01")).toMatchObject({ ok: false, message: expect.stringMatching(/ended on 2027-08-31/) });
    expect(findCoupon(s, "NOPE", "2027-07-01")).toMatchObject({ ok: false, message: expect.stringMatching(/no coupon NOPE/) });
  });
});

describe("coupons on Add Discount", () => {
  it("Off by default: no coupon field, and a code is refused", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).couponsOn).toBe(false);
    const id = await order();
    expect((await discountBoxProps(id, { userId: null, role: "owner" }))?.couponsOn).toBe(false);
    const r = await add(id, "WELCOME");
    expect(r.ok).toBe(false);
    expect(await listDiscounts(id)).toHaveLength(0);
  });
  it("On: the amount comes from the list, whatever staff typed, and the code is in the history", async () => {
    await saveSetting("couponsOn" as never, true as never);
    await saveSetting("couponCodes" as never, "SUMMER10 = 10%\nWELCOME = $25 until 2099-12-31" as never);
    try {
      const id = await order();
      expect((await discountBoxProps(id, { userId: null, role: "owner" }))?.couponsOn).toBe(true);
      const r = await add(id, "summer10", { type: "amount", value: "999" });
      expect(r.ok).toBe(true);
      const list = await listDiscounts(id);
      expect(list).toHaveLength(1);
      expect(list[0].cents).toBe(2000); // 10% of $200, not the $999 typed
      const hist = await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, id));
      expect(hist.map((h) => h.reason).join(" ")).toContain("coupon SUMMER10");
      expect((await discountBoxProps(id, { userId: null, role: "owner" }))?.discounts[0].how).toMatch(/^Coupon SUMMER10: 10%/);
      expect((await add(id, "WELCOME")).ok).toBe(true);
      expect((await listDiscounts(id)).map((d) => d.cents).sort()).toEqual([2000, 2500]);
      expect((await add(id, "WRONG")).message).toMatch(/no coupon WRONG/);
      // audit: a coupon is used once on an order; removed, it can be added again
      expect((await add(id, "summer10")).message).toMatch(/The coupon SUMMER10 is already on this order/);
      expect((await listDiscounts(id))).toHaveLength(2);
      const { removeDiscount } = await import("@/lib/order-discounts");
      const s10 = (await listDiscounts(id)).find((d) => d.cents === 2000)!;
      await removeDiscount(id, s10.id, null);
      expect((await add(id, "SUMMER10")).ok).toBe(true);
    } finally {
      await saveSetting("couponsOn" as never, false as never);
    }
  });
  it("the panel shows the field only while the switch is on", () => {
    const src = readFileSync("src/app/admin/(app)/orders/[id]/DiscountPanel.tsx", "utf8");
    expect(src).toContain("{props.couponsOn && (");
    expect(src).toContain("data-coupon-field");
  });
});
