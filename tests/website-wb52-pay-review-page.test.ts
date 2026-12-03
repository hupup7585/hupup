import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/* WB-52 (deep check website, Dec 2, 2026): on the live site with the Terms still a draft, a payment link for an order
   with no delivery address goes straight to the secure card page (today). "review" shows our page first (Setup box, no
   Terms box). With the Terms on for the payment page, the page shows the Terms box as before. */
const h = vi.hoisted(() => ({ redirected: "" as string, order: null as any }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "Mozilla/5.0" }) }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => ((h.redirected = u), undefined), notFound: () => { throw new Error("not found"); } }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
vi.mock("@/lib/order-pricing", () => ({ ensurePriced: async () => true, ensureGroupPriced: async () => true }));
vi.mock("@/lib/orders", async (orig) => ({
  ...(await orig<typeof import("@/lib/orders")>()),
  getOrderWithItems: async () => h.order,
  getPaymentGroup: async () => ({ primary: h.order, orders: [h.order], due: h.order.order.totalCents - h.order.order.paidCents, paid: false }),
}));

process.env.AUTH_SECRET = "test-secret-at-least-24-characters-long";
process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
const envBefore = process.env.VERCEL_ENV;
process.env.VERCEL_ENV = "production"; // the live site, Terms a draft
afterAll(() => {
  if (envBefore === undefined) delete process.env.VERCEL_ENV;
  else process.env.VERCEL_ENV = envBefore;
});
const { default: PayPage } = await import("@/app/pay/[orderId]/page");
const { payToken } = await import("@/lib/rental-terms");
const { saveSetting } = await import("@/lib/settings");
const { renderToStaticMarkup } = await import("react-dom/server");

const open = async () => renderToStaticMarkup((await PayPage({ params: Promise.resolve({ orderId: "1008" }), searchParams: Promise.resolve({ t: payToken(8) }) })) as never);

beforeEach(() => {
  h.redirected = "";
  h.order = {
    order: { id: 8, status: "PENDING_PAYMENT", subtotalCents: 16500, totalCents: 17841, paidCents: 0, deliveryFeeCents: 0, taxCents: 1341, taxPercent: "8.125", offerDiscountCents: 0, offerNote: null, deliveryAddress: null, eventDate: "2026-12-14", pickupDate: "2026-12-15", holdExpiresAt: null, linkHoldKind: null },
    items: [{ id: 80, qty: 1, name: "Castle", unitPriceCents: 16500 }],
    services: [],
    customer: { id: 4, phone: "+18455550140", name: "L W", email: null },
  };
});

describe("WB-52: the payment link's review page", () => {
  it("(a) default direct: no delivery address goes straight to the secure card page", async () => {
    await open();
    expect(h.redirected).toMatch(/hupuptest/);
  });
  it("(b) review: our page shows first, with no Terms box", async () => {
    await saveSetting("payReviewPageMode" as never, "review" as never);
    const html = await open();
    expect(h.redirected).toBe("");
    expect(html).not.toMatch(/agree to the Terms/i);
  });
  it("(c) Terms on for the payment page: the page with the Terms box", async () => {
    await saveSetting("payReviewPageMode" as never, "direct" as never);
    await saveSetting("termsSwitchScope" as never, "all" as never);
    await saveSetting("termsLiveOn" as never, true as never);
    const html = await open();
    expect(h.redirected).toBe("");
    expect(html).toMatch(/Terms/);
    await saveSetting("termsLiveOn" as never, false as never);
    await saveSetting("termsSwitchScope" as never, "website" as never);
  });
});
