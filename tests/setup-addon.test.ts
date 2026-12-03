import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Setup on the pay page (Abraham, Dec 1, 2026, 1:45 PM ET, via Hark): the customer may add the Owner's Setup service
 * from Admin > Services. Price and name come only from Admin; no Setup service with a price = no option. The line is an
 * order service: its own line, taxed with rentals and delivery (when the service is taxable), in the same payment.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); }, useRouter: () => ({ refresh() {} }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.5", "user-agent": "UA" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getOrderWithItems, getPaymentGroup, orderNumber } from "@/lib/orders";
import { taxOn } from "@/lib/pricing";
import { paymentLink } from "@/lib/sola";
import { prefillFor } from "@/lib/pay-prefill";
import { businessOrderEmail } from "@/lib/order-email";
import { docFromBooking, docDetail } from "@/lib/invoices";
import { addService, listServices } from "@/lib/order-services";
import { payBreakdown } from "@/lib/pay-breakdown";
import { paidSummary, paidSummaryText } from "@/lib/paid-summary";
import { payToken } from "@/lib/rental-terms";
import { SETUP_NOTE, applySetupChoice, setupLabel, setupService } from "@/lib/setup-addon";
import { setSetupAction } from "@/app/pay/[orderId]/actions";

const SUB = 15000;
const FEE = 1000;
const PCT = "8.125";
const baseTax = taxOn(SUB + FEE, PCT);
const baseTotal = SUB + FEE + baseTax;
let productId = 0;
let customerId = 0;

async function pricedOrder() {
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "PENDING_PAYMENT", channel: "PHONE", customerId, eventDate: "2026-12-14", pickupDate: "2026-12-15", deliveryAddress: "12 Forest Road, Monroe, NY 10950", subtotalCents: SUB, deliveryFeeCents: FEE, deliveryZone: "area", taxPercent: PCT, taxCents: baseTax, totalCents: baseTotal, holdExpiresAt: new Date(Date.now() + 3600_000) })
    .returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId, qty: 1, unitPriceCents: SUB });
  return o.id;
}
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const catalog = (v: Partial<typeof schema.serviceCatalog.$inferInsert> & { name: string; priceCents: number }) => db.insert(schema.serviceCatalog).values(v).returning();

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_PAYMENTSITE_NAME = "hupupattractions";
  process.env.AUTH_SECRET ??= "test-secret-for-pay-links";
  const [c] = await db.insert(schema.customers).values({ name: "Klein, Sara", phone: "+18454157585", email: "sara@example.com" }).returning();
  customerId = c.id;
  const [cat] = await db.insert(schema.categories).values({ name: "Jumping balloons" }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: SUB, quantity: 5 }).returning();
  productId = p.id;
});

describe("no Setup service with a price in Admin: no option", () => {
  it("empty Services list, other services, a $0 or switched-off Setup: hidden", async () => {
    expect(await setupService()).toBeNull();
    await catalog({ name: "Delivery", priceCents: 1500 });
    expect(await setupService()).toBeNull();
    const [off] = await catalog({ name: "Setup", priceCents: 5000, active: false });
    expect(await setupService()).toBeNull();
    await db.delete(schema.serviceCatalog).where(eq(schema.serviceCatalog.id, off.id));
    const [zero] = await catalog({ name: "Setup", priceCents: 0 });
    expect(await setupService()).toBeNull();
    await db.delete(schema.serviceCatalog).where(eq(schema.serviceCatalog.id, zero.id));
  });
  it("the pay page shows the box only when there is one, and never with nothing to pay", () => {
    const src = readFileSync("src/app/pay/[orderId]/page.tsx", "utf8");
    expect(src).toContain('{setup && <SetupChoice orderId={id} token={t!} label={setupLabel(setup, setupItems, setupKj, await (await import("@/lib/setup-addon")).setupCentsForOrder(setup, setupDay.order.id, [], setupKj))} chosen={setupChosen} />}'); // Payments decision Y19
    expect(src).toContain('const setup = !paidInFull && o.status === "PENDING_PAYMENT" && due > 0 ? await setupService() : null;');
  });
});

describe("with the Owner's Setup service ($50.00, taxable)", () => {
  let id = 0;
  it("the box reads exactly the name and price from Admin", async () => {
    await catalog({ name: "Setup", priceCents: 5000, taxable: true });
    const s = (await setupService())!;
    expect(s).toMatchObject({ name: "Setup", priceCents: 5000, taxable: true });
    expect(setupLabel(s)).toBe("Setup $50.00");
  });

  it("total without Setup is unchanged; with Setup: + $50.00 and the tax on it (one tax on rentals + delivery + Setup)", async () => {
    id = await pricedOrder();
    expect((await getPaymentGroup(id))!.due).toBe(baseTotal);
    expect(await applySetupChoice(id, true)).toBe(true);
    const o = await order(id);
    expect(o.taxCents).toBe(taxOn(SUB + FEE + 5000, PCT));
    expect(o.totalCents).toBe(SUB + FEE + 5000 + taxOn(SUB + FEE + 5000, PCT));
    expect((await getPaymentGroup(id))!.due).toBe(o.totalCents);
    // ticking again changes nothing (one Setup line at most)
    expect(await applySetupChoice(id, true)).toBe(false);
    expect((await listServices(id)).filter((x) => x.note === SETUP_NOTE)).toHaveLength(1);
  });

  it("charged in the same payment: the card page amount is the total with Setup", async () => {
    const group = (await getPaymentGroup(id))!;
    const link = new URL(paymentLink({ orderId: id, amountCents: group.due, prefill: prefillFor(group.primary, group.orders, `#${orderNumber(id)}`) })!);
    expect(link.searchParams.get("xAmount")).toBe(((await order(id)).totalCents! / 100).toFixed(2));
  });

  it("its own line on the pay page summary, and the lines add up to the total", async () => {
    const group = (await getPaymentGroup(id))!;
    const b = payBreakdown(group.orders);
    const lines = b.days[0].lines;
    expect(lines).toContainEqual(expect.objectContaining({ label: "Setup", cents: 5000 }));
    expect(lines.reduce((n, l) => n + l.cents, 0)).toBe((await order(id)).totalCents);
  });

  it("on the confirmation, the invoice, the business email and the Admin order page", async () => {
    const group = (await getPaymentGroup(id))!;
    const summary = paidSummary(`#${orderNumber(id)}`, group.orders as never);
    expect(paidSummaryText(summary)).toContain("Setup");
    const doc = await docFromBooking(id, "invoice", 1);
    const d = (await docDetail(doc.id))!;
    expect(d.lines.map((l) => [l.description, l.unitCents])).toContainEqual(["Setup", 5000]);
    expect(d.doc.amountCents).toBe((await order(id)).totalCents);
    const full = (await getOrderWithItems(id))!;
    expect(businessOrderEmail(full, full.order.totalCents!).text).toContain("Setup");
    // the Admin order page lists the order's services (ServicesPanel, from listServices)
    expect(full.services.map((x) => [x.name, x.amountCents])).toContainEqual(["Setup", 5000]);
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain("ServicesPanel");
  });

  it("unticked before paying: the line comes off and the total is back", async () => {
    expect(await applySetupChoice(id, false)).toBe(true);
    expect((await order(id)).totalCents).toBe(baseTotal);
    expect(await listServices(id)).toEqual([]);
  });

  it("a Setup line staff added in Admin is never taken off by the pay page", async () => {
    const id2 = await pricedOrder();
    await addService(id2, { name: "Setup", amount: "50" }, null);
    await applySetupChoice(id2, false);
    expect((await listServices(id2)).map((x) => x.name)).toEqual(["Setup"]);
  });
});

describe("a price change in Admin shows on the website", () => {
  it("the box and a newly chosen line use the new price and name", async () => {
    await db.update(schema.serviceCatalog).set({ priceCents: 6500, name: "Setup and takedown" }).where(eq(schema.serviceCatalog.name, "Setup"));
    const s = (await setupService())!;
    expect(setupLabel(s)).toBe("Setup and takedown $65.00");
    const id = await pricedOrder();
    await applySetupChoice(id, true);
    expect((await listServices(id)).map((x) => [x.name, x.amountCents])).toEqual([["Setup and takedown", 6500]]);
    expect((await order(id)).totalCents).toBe(SUB + FEE + 6500 + taxOn(SUB + FEE + 6500, PCT));
  });
  it("a Setup service the Owner marked not taxable adds no tax", async () => {
    await db.update(schema.serviceCatalog).set({ taxable: false }).where(eq(schema.serviceCatalog.name, "Setup and takedown"));
    const id = await pricedOrder();
    await applySetupChoice(id, true);
    expect((await order(id)).taxCents).toBe(baseTax);
    expect((await order(id)).totalCents).toBe(baseTotal + 6500);
  });
});

describe("the pay page's Setup box (server side)", () => {
  it("needs the order's own link, and is refused once paid", async () => {
    const id = await pricedOrder();
    expect(await setSetupAction(id, "wrong-token", true)).toEqual({ ok: false });
    expect(await listServices(id)).toEqual([]);
    expect(await setSetupAction(id, payToken(id), true)).toEqual({ ok: true });
    expect((await listServices(id)).map((x) => x.note)).toEqual([SETUP_NOTE]);
    expect(await setSetupAction(id, payToken(id), false)).toEqual({ ok: true });
    expect(await listServices(id)).toEqual([]);
    await db.update(schema.orders).set({ status: "CONFIRMED", paidCents: baseTotal } as never).where(eq(schema.orders.id, id));
    expect(await setSetupAction(id, payToken(id), true)).toEqual({ ok: false });
  });
  it("refused once the link's hold has ended (as the pay button), the order unchanged", async () => {
    const id = await pricedOrder();
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, id));
    const { linkRulesActive } = await import("@/lib/late-payment");
    if (!linkRulesActive()) return; // the link rule is off here: nothing expires
    expect(await setSetupAction(id, payToken(id), true)).toEqual({ ok: false });
    expect(await listServices(id)).toEqual([]);
  });
  it("refused when there is no Setup service with a price", async () => {
    await db.update(schema.serviceCatalog).set({ active: false });
    const id = await pricedOrder();
    expect(await setSetupAction(id, payToken(id), true)).toEqual({ ok: false });
    expect(await listServices(id)).toEqual([]);
  });
});
