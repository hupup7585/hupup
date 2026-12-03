import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Order discounts (Abraham, Dec 2, 2026, URGENT): "Add Discount" on every order screen in Admin. Dollars or percent,
 * the whole order or one line, before or after delivery, tax again on the lower amount, several discounts each with
 * an X, never below $0, its own "Discount" line everywhere, credit owed on a paid order (nothing refunded), the
 * payment link asks for the new balance, Owner always / Secretary only when allowed / Delivery never. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
let role = "owner";
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { editOrderItems, getOrderWithItems, getPaymentGroup, orderNumber } from "@/lib/orders";
import { taxOn } from "@/lib/pricing";
import { paymentLink } from "@/lib/sola";
import { prefillFor } from "@/lib/pay-prefill";
import { businessOrderEmail } from "@/lib/order-email";
import { docFromBooking, docDetail } from "@/lib/invoices";
import { customerServiceText, listServices, removeService, updateService } from "@/lib/order-services";
import { addDiscount, creditOwedCents, discountBoxProps, discountRefusal, listDiscounts, parseDiscount, quoteWithDiscount, removeDiscount } from "@/lib/order-discounts";
import { addDiscountAction, removeDiscountAction } from "@/app/admin/(app)/orders/[id]/discount-actions";

let productId = 0;
let customerId = 0;
const SUB = 15000;
const FEE = 1000;
const PCT = "8.125";
const baseTax = taxOn(SUB + FEE, PCT);
const baseTotal = SUB + FEE + baseTax;

async function pricedOrder(extra: Partial<typeof schema.orders.$inferInsert> = {}) {
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "PENDING_PAYMENT", channel: "POS", customerId, eventDate: "2026-12-07", pickupDate: "2026-12-08", deliveryAddress: "12 Forest Road, Monroe, NY 10950", subtotalCents: SUB, deliveryFeeCents: FEE, deliveryZone: "area", taxPercent: PCT, taxCents: baseTax, totalCents: baseTotal, holdExpiresAt: new Date(Date.now() + 3600_000), ...extra })
    .returning();
  const [line] = await db.insert(schema.orderItems).values({ orderId: o.id, productId, qty: 1, unitPriceCents: SUB }).returning();
  return { id: o.id, lineId: line.id };
}
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const totalFor = (off: number, sub = SUB) => sub + FEE - off + taxOn(Math.max(0, sub + FEE - off), PCT);

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_PAYMENTSITE_NAME = "hupupattractions";
  const [c] = await db.insert(schema.customers).values({ name: "Klein, Sara", phone: "+18454157585", email: "sara@example.com" }).returning();
  customerId = c.id;
  const [cat] = await db.insert(schema.categories).values({ name: "Jumping balloons" }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: SUB, quantity: 5 }).returning();
  productId = p.id;
});

describe("what staff type is checked", () => {
  it("dollars with up to 2 decimals, percent from 0 to 100, a short plain reason", () => {
    expect(parseDiscount({ type: "amount", value: "25" })).toMatchObject({ ok: true, spec: { type: "amount", amountCents: 2500, lineId: null, afterDelivery: false, reason: null } });
    expect(parseDiscount({ type: "amount", value: "$1,025.50" })).toMatchObject({ ok: true, spec: { amountCents: 102550 } });
    expect(parseDiscount({ type: "amount", value: "12.345" })).toMatchObject({ ok: false });
    expect(parseDiscount({ type: "amount", value: "0" })).toMatchObject({ ok: false });
    expect(parseDiscount({ type: "amount", value: "-5" })).toMatchObject({ ok: false });
    expect(parseDiscount({ type: "percent", value: "10%" })).toMatchObject({ ok: true, spec: { type: "percent", percent: 10 } });
    expect(parseDiscount({ type: "percent", value: "12.5" })).toMatchObject({ ok: true, spec: { percent: 12.5 } });
    expect(parseDiscount({ type: "percent", value: "101" })).toMatchObject({ ok: false });
    expect(parseDiscount({ type: "percent", value: "0" })).toMatchObject({ ok: false });
    expect(parseDiscount({ type: "amount", value: "5", reason: "<b>x</b>" })).toMatchObject({ ok: false });
    expect(parseDiscount({ type: "amount", value: "5", reason: "x".repeat(121) })).toMatchObject({ ok: false });
    expect(parseDiscount({ type: "amount", value: "5", lineId: "order", reason: "  Returning   customer " })).toMatchObject({ ok: true, spec: { lineId: null, reason: "Returning customer" } });
  });
});

describe("the money", () => {
  it("dollar discount on the whole order, before delivery: tax worked out again on the lower amount", async () => {
    const { id } = await pricedOrder();
    const r = await addDiscount(id, { type: "amount", value: "20", reason: "Returning customer" }, null);
    expect(r.cents).toBe(2000);
    const o = await order(id);
    expect(o.totalCents).toBe(totalFor(2000));
    expect(o.taxCents).toBe(taxOn(SUB + FEE - 2000, PCT));
    expect(o.subtotalCents).toBe(SUB);
  });
  it("percent on the whole order counts the rentals only (before the delivery fee)", async () => {
    const { id } = await pricedOrder();
    expect((await addDiscount(id, { type: "percent", value: "10" }, null)).cents).toBe(1500);
    expect((await order(id)).totalCents).toBe(totalFor(1500));
  });
  it("percent after the delivery fee counts the delivery too", async () => {
    const { id } = await pricedOrder();
    expect((await addDiscount(id, { type: "percent", value: "10", afterDelivery: true }, null)).cents).toBe(1600);
    expect((await order(id)).totalCents).toBe(totalFor(1600));
  });
  it("one line item: the percent is of that line only; a line from another order is refused", async () => {
    const { id } = await pricedOrder({ subtotalCents: SUB * 2 });
    const [second] = await db.insert(schema.orderItems).values({ orderId: id, productId, qty: 1, unitPriceCents: 5000 }).returning();
    expect((await addDiscount(id, { type: "percent", value: "50", lineId: second.id }, null)).cents).toBe(2500);
    const other = await pricedOrder();
    await expect(addDiscount(id, { type: "amount", value: "5", lineId: other.lineId }, null)).rejects.toThrow(/not on this order/);
  });
  it("several discounts, each its own line; removing one puts the total back", async () => {
    const { id } = await pricedOrder();
    await addDiscount(id, { type: "amount", value: "10", reason: "First" }, null);
    const b = await addDiscount(id, { type: "percent", value: "10", reason: "Second" }, null);
    let list = await listDiscounts(id);
    expect(list.map((d) => [d.reason, d.cents])).toEqual([["First", 1000], ["Second", 1500]]);
    expect((await order(id)).totalCents).toBe(totalFor(2500));
    await removeDiscount(id, b.serviceId, null);
    list = await listDiscounts(id);
    expect(list.map((d) => d.cents)).toEqual([1000]);
    expect((await order(id)).totalCents).toBe(totalFor(1000));
  });
  it("the total never goes below $0: a too-big discount stops at $0, then no more can be added", async () => {
    const { id } = await pricedOrder();
    expect((await addDiscount(id, { type: "amount", value: "500" }, null)).cents).toBe(SUB);
    expect((await addDiscount(id, { type: "amount", value: "500", afterDelivery: true }, null)).cents).toBe(FEE);
    const o = await order(id);
    expect(o.totalCents).toBe(0);
    expect(o.taxCents).toBe(0);
    await expect(addDiscount(id, { type: "amount", value: "1" }, null)).rejects.toThrow(/already at \$0\.00/);
    await expect(addDiscount(id, { type: "percent", value: "100" }, null)).rejects.toThrow(/already at \$0\.00/);
  });
  it("a cancelled order takes no discount", async () => {
    const { id } = await pricedOrder({ status: "CANCELLED" });
    await expect(addDiscount(id, { type: "amount", value: "5" }, null)).rejects.toThrow(/cancelled/);
  });
});

describe("paid orders, payment links and promos", () => {
  it("a paid-in-full order: the difference is credit owed; nothing is refunded and the paid amount stays", async () => {
    const { id } = await pricedOrder({ status: "CONFIRMED", paidCents: baseTotal, holdExpiresAt: null });
    await addDiscount(id, { type: "amount", value: "30", reason: "Late delivery" }, null);
    const o = await order(id);
    expect(o.paidCents).toBe(baseTotal);
    expect(o.refundedCents ?? 0).toBe(0);
    expect(creditOwedCents(o)).toBe(baseTotal - totalFor(3000));
    const props = (await discountBoxProps(id, { userId: null, role: "owner" }))!;
    expect(props.creditCents).toBe(baseTotal - totalFor(3000));
    const group = (await getPaymentGroup(id))!;
    expect(group.due).toBeLessThanOrEqual(0);
  });
  it("a payment link already sent asks for the new balance (the link amount is worked out when opened)", async () => {
    const { id } = await pricedOrder();
    const before = (await getPaymentGroup(id))!.due;
    expect(before).toBe(baseTotal);
    await addDiscount(id, { type: "amount", value: "25", reason: "Returning customer" }, null);
    const o = await order(id);
    const group = (await getPaymentGroup(id))!;
    expect(group.due).toBe(o.totalCents);
    const link = new URL(paymentLink({ orderId: id, amountCents: group.due, prefill: prefillFor(group.primary, group.orders, `#${orderNumber(id)}`) })!);
    expect(link.searchParams.get("xAmount")).toBe((o.totalCents! / 100).toFixed(2));
    expect(link.searchParams.get("xDescription")).toContain("Discount -$25.00");
  });
  it("comes after a promo already on the order; both lines show", async () => {
    const promo = 1500;
    const { id } = await pricedOrder({ subtotalCents: SUB - promo, offerDiscountCents: promo, offerNote: "Winter promo", taxCents: taxOn(SUB - promo + FEE, PCT), totalCents: SUB - promo + FEE + taxOn(SUB - promo + FEE, PCT) });
    expect((await addDiscount(id, { type: "percent", value: "10", reason: "Friend" }, null)).cents).toBe(Math.round((SUB - promo) / 10));
    const o = await order(id);
    expect(o.offerDiscountCents).toBe(promo);
    expect(o.totalCents).toBe(totalFor(1350, SUB - promo));
    const doc = await docFromBooking(id, "invoice", 1);
    const d = (await docDetail(doc.id))!;
    expect(d.lines.map((l) => l.description)).toContain("Discount (Friend)");
    expect(d.doc.amountCents).toBe(o.totalCents);
  });
});

describe("the Discount line everywhere", () => {
  let id = 0;
  beforeAll(async () => {
    id = (await pricedOrder()).id;
    await addDiscount(id, { type: "amount", value: "15", reason: "Returning customer" }, null);
  });
  it("invoice and receipt", async () => {
    const doc = await docFromBooking(id, "invoice", 1);
    const d = (await docDetail(doc.id))!;
    expect(d.lines.map((l) => [l.description, l.unitCents])).toContainEqual(["Discount (Returning customer)", -1500]);
    expect(d.doc.amountCents).toBe((await order(id)).totalCents);
  });
  it("texts (the customer line) and the order email", async () => {
    const [s] = await listServices(id);
    expect(customerServiceText(s)).toBe("Discount -$15.00 (Returning customer)");
    const full = (await getOrderWithItems(id))!;
    const t = businessOrderEmail(full, full.order.totalCents!).text;
    expect(t).toContain("  Discount: -$15.00 (Returning customer)");
    expect(t).not.toContain("Service 1: Discount");
  });
  it("who added it and when, in the order history and the activity log", async () => {
    const h = await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, id));
    expect(h.map((x) => x.reason).join(" | ")).toContain("Discount added: $15.00 on the order, reason: Returning customer by Owner");
    const props = (await discountBoxProps(id, { userId: null, role: "owner" }))!;
    expect(props.discounts[0]).toMatchObject({ cents: 1500, reason: "Returning customer", by: "Owner", how: "Dollar amount on the order" });
    expect(props.discounts[0].at).toBeTruthy();
  });
});

describe("who may give a discount", () => {
  const sec = { userId: 5, role: "secretary" };
  it("Owner always; Secretary only with the switch on and up to the maximum; Delivery never", async () => {
    expect(await discountRefusal({ userId: null, role: "owner" }, {})).toBeNull();
    expect(await discountRefusal(sec, { officeDiscountsOn: false })).toMatch(/Only the Owner/);
    expect(await discountRefusal(sec, { officeDiscountsOn: true })).toBeNull();
    expect(await discountRefusal(sec, { officeDiscountsOn: true, officeDiscountMax: "50" }, 6000)).toMatch(/up to \$50\.00/);
    expect(await discountRefusal(sec, { officeDiscountsOn: true, officeDiscountMax: "50" }, 4000)).toBeNull();
    expect(await discountRefusal({ userId: 6, role: "delivery" }, { officeDiscountsOn: true })).toMatch(/Only the Owner/);
  });
  it("the Secretary maximum is checked on the real amount (a percent too)", async () => {
    const { id } = await pricedOrder();
    await expect(addDiscount(id, { type: "percent", value: "50" }, 5, { maxCents: 5000 })).rejects.toThrow(/up to \$50\.00/);
    expect((await order(id)).totalCents).toBe(baseTotal);
  });
  it("the switch is Off by default, and the actions follow it", async () => {
    const { SETTING_DEFAULTS } = await import("@/lib/settings");
    expect((SETTING_DEFAULTS as Record<string, unknown>).officeDiscountsOn).toBe(false);
    const { id } = await pricedOrder();
    role = "secretary";
    expect(await addDiscountAction(id, { type: "amount", value: "5", lineId: "order", afterDelivery: false, reason: "" })).toMatchObject({ ok: false });
    role = "delivery";
    expect(await addDiscountAction(id, { type: "amount", value: "5", lineId: "order", afterDelivery: false, reason: "" })).toMatchObject({ ok: false });
    expect((await order(id)).totalCents).toBe(baseTotal);
    role = "owner";
    expect(await addDiscountAction(id, { type: "amount", value: "5", lineId: "order", afterDelivery: false, reason: "" })).toMatchObject({ ok: true });
    const [d] = await listDiscounts(id);
    role = "delivery";
    expect(await removeDiscountAction(id, d.id)).toMatchObject({ ok: false });
    role = "owner";
    expect(await removeDiscountAction(id, d.id)).toMatchObject({ ok: true });
    expect((await order(id)).totalCents).toBe(baseTotal);
  });
});

describe("New Booking live total", () => {
  it("takes the discount off and works out the tax again; a wrong value shows the problem", () => {
    const q = { subtotalCents: SUB, deliveryCents: FEE, taxCents: baseTax, taxPercent: Number(PCT), totalCents: baseTotal };
    expect(quoteWithDiscount(q, { type: "amount", value: "20" })).toMatchObject({ discountCents: 2000, totalCents: totalFor(2000) });
    expect(quoteWithDiscount(q, { type: "percent", value: "10", afterDelivery: true })).toMatchObject({ discountCents: 1600, totalCents: totalFor(1600) });
    expect(quoteWithDiscount(q, { type: "amount", value: "99999" })).toMatchObject({ discountCents: SUB, totalCents: totalFor(SUB) });
    expect(quoteWithDiscount(q, { type: "amount", value: "99999", afterDelivery: true })).toMatchObject({ discountCents: SUB + FEE, totalCents: 0 });
    expect(quoteWithDiscount(q, { type: "percent", value: "300" }).discountProblem).toBeTruthy();
    expect(quoteWithDiscount(q, null)).toEqual(q);
  });
});

describe("the button is on every order screen", () => {
  const read = (p: string) => readFileSync(p, "utf8");
  it("order page, Edit Order and New Booking", () => {
    expect(read("src/app/admin/(app)/orders/[id]/page.tsx")).toContain("<DiscountPanel");
    expect(read("src/app/admin/(app)/pos/page.tsx")).toContain("<DiscountPanel");
    expect(read("src/app/admin/(app)/pos/PosForm.tsx")).toContain("data-pos-add-discount");
    const panel = read("src/app/admin/(app)/orders/[id]/DiscountPanel.tsx");
    for (const s of ["Add Discount", "Dollar Amount ($)", "Percent (%)", "Whole Order", "Before the Delivery Fee", "After the Delivery Fee", "data-discount-remove", "data-credit-owed"]) expect(panel).toContain(s);
  });
});

describe("audit (Dec 3, 2026): a line discount after Edit Order", () => {
  it("keeps following its item when the lines are saved again with new ids, and every change is logged", async () => {
    const { id, lineId } = await pricedOrder({ eventDate: "2026-12-21", pickupDate: "2026-12-22" });
    const d = await addDiscount(id, { type: "percent", value: "20", lineId }, null);
    expect(d.cents).toBe(3000);
    const r = await editOrderItems(id, { items: [{ productId, qty: 1 }], eventDate: "2026-12-21", pickupDate: "2026-12-22" });
    expect(r).toMatchObject({ ok: true });
    const rows = (await db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, id))).filter((x) => x.amountCents < 0);
    expect(rows.map((x) => x.amountCents)).toEqual([-3000]);
    // two of the item: 20% of both
    expect((await editOrderItems(id, { items: [{ productId, qty: 2 }], eventDate: "2026-12-21", pickupDate: "2026-12-22" })).ok).toBe(true);
    const after = (await db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, id))).filter((x) => x.amountCents < 0);
    expect(after.map((x) => x.amountCents)).toEqual([-6000]);
    const log = (await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, String(id)))).filter((l) => l.action === "order.discount_recalculated");
    expect(log.map((l) => (l.after as { cents: number }).cents)).toContain(6000);
  });
});

describe("audit (Dec 3, 2026): the Services box never changes a discount", () => {
  it("refuses to change or remove a discount row there", async () => {
    const { id } = await pricedOrder({ eventDate: "2026-12-28", pickupDate: "2026-12-29" });
    const d = await addDiscount(id, { type: "amount", value: "10" }, null);
    await expect(removeService(id, d.serviceId, null)).rejects.toThrow(/Discounts box/);
    await expect(updateService(id, d.serviceId, { name: "Discount", amount: "100" } as never, null)).rejects.toThrow(/Discounts box/);
    expect((await db.select().from(schema.orderServices).where(eq(schema.orderServices.id, d.serviceId)))[0].amountCents).toBe(-1000);
  });
});

describe("audit (Dec 3, 2026): credit owed with a refund added back to the balance", () => {
  it("counts the refund once: $100 paid, $30 refunded and owed again, a $50 order now = $20 credit", () => {
    expect(creditOwedCents({ totalCents: 5000, subtotalCents: 5000, paidCents: 10000, refundedCents: 3000, refundDueAgainCents: 3000 })).toBe(2000);
    expect(creditOwedCents({ totalCents: 5000, subtotalCents: 5000, paidCents: 10000, refundedCents: 0, refundDueAgainCents: 0 })).toBe(5000);
    expect(creditOwedCents({ totalCents: 10000, subtotalCents: 10000, paidCents: 10000, refundedCents: 3000, refundDueAgainCents: 3000 })).toBe(0);
  });
});

describe("audit (Dec 3, 2026): the Secretary's most is for the whole order", () => {
  it("five $50 discounts are not five times the most; the Owner's own discount does not count", async () => {
    const [u] = await db.insert(schema.adminUsers).values({ name: "Desk Od", phone: "+18455550977", role: "secretary" }).returning();
    const { id } = await pricedOrder({ eventDate: "2027-01-04", pickupDate: "2027-01-05" });
    await addDiscount(id, { type: "amount", value: "20" }, null); // the Owner's
    expect((await addDiscount(id, { type: "amount", value: "30" }, u.id, { maxCents: 5000 })).cents).toBe(3000);
    await expect(addDiscount(id, { type: "amount", value: "30" }, u.id, { maxCents: 5000 })).rejects.toThrow(/up to \$50\.00 on an order \(\$30\.00 is already given\)/);
    expect((await addDiscount(id, { type: "amount", value: "20" }, u.id, { maxCents: 5000 })).cents).toBe(2000);
  });
});
