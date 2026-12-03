import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* /pay billing address box (Abraham, Nov 29, 2026, 8:44 PM): only one box, "Billing address is the same as the delivery
 * address". Checked: the delivery address goes to Sola as xBillStreet / xBillCity / xBillState / xBillZip. Unchecked: no
 * billing address is sent, so Sola's own card page asks for it (decision 52, option b, until Abraham gives words for
 * typed fields here). The delivery (xShip*) fields are sent either way. Whole review-and-pay step, in-memory DB. */
const h = vi.hoisted(() => ({ redirected: "" as string, order: null as unknown }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "1.2.3.4", "user-agent": "UA" }) }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => ((h.redirected = u), undefined) }));
vi.mock("@/lib/order-pricing", () => ({ ensurePriced: async () => true, ensureGroupPriced: async () => true }));
vi.mock("@/lib/orders", async (orig) => ({
  ...(await orig<typeof import("@/lib/orders")>()),
  getOrderWithItems: async () => h.order,
  getPaymentGroup: async () => (h.order ? ((o: any) => ({ primary: o, orders: [o], due: (o.order.totalCents ?? o.order.subtotalCents) - o.order.paidCents }))(h.order) : null),
}));
vi.mock("@/lib/rental-terms", async (orig) => ({ ...(await orig<typeof import("@/lib/rental-terms")>()), recordTermsAcceptance: async () => 1 }));

process.env.AUTH_SECRET = "test-secret-at-least-24-characters-long";
process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
const { agreeAndPayAction } = await import("@/app/pay/[orderId]/actions");
const { payToken } = await import("@/lib/rental-terms");
const { BILLING_SAME_AS_DELIVERY } = await import("@/lib/billing-address");

const ADDRESS = "12 Forest Road, Monroe, NY 10950";
const params = () => new URL(h.redirected).searchParams;

beforeEach(() => {
  h.redirected = "";
  h.order = { order: { id: 8, status: "PENDING_PAYMENT", subtotalCents: 16500, totalCents: 17841, paidCents: 0, deliveryAddress: ADDRESS, eventDate: "2026-12-14", pickupDate: "2026-12-15" }, items: [], customer: { id: 4, phone: "+18455550140", name: "Leah Weiss", email: null } };
});

describe("/pay: Billing address is the same as the delivery address", () => {
  it("the box has Abraham's exact words, starts unchecked, and shows only when there is a delivery address", () => {
    expect(BILLING_SAME_AS_DELIVERY).toBe("Billing address is the same as the delivery address");
    const form = readFileSync("src/app/pay/[orderId]/PayForm.tsx", "utf8");
    expect(form).toContain("{BILLING_SAME_AS_DELIVERY}");
    expect(form).toContain('const [billingSame, setBillingSame] = useState(billingBox === "prechecked");'); // Y33: unticked unless the Owner picks prechecked
    expect(form).toContain('billingBox = "unchecked"');
    expect(form).toContain("{deliveryAddress && (");
    // no other new customer words (no typed billing fields until Abraham gives them, decision 52)
    expect(form).not.toMatch(/Billing street|Billing ZIP|billing address first/i);
  });
  it("checked: the delivery address goes to Sola as the billing address", async () => {
    await agreeAndPayAction(8, payToken(8), true, { transactional: false, marketing: false }, true);
    const p = params();
    expect([p.get("xBillStreet"), p.get("xBillCity"), p.get("xBillState"), p.get("xBillZip")]).toEqual(["12 Forest Road", "Monroe", "NY", "10950"]);
    expect(p.get("xAmount")).toBe("178.41");
  });
  it("unchecked: no billing address is sent (Sola's page asks), the delivery address still is", async () => {
    await agreeAndPayAction(8, payToken(8), true, { transactional: false, marketing: false }, false);
    const p = params();
    for (const k of ["xBillStreet", "xBillCity", "xBillState", "xBillZip"]) expect(p.get(k), k).toBeNull();
    expect(p.get("xShipStreet")).toBeTruthy();
    expect(p.get("xAmount")).toBe("178.41");
  });
  it("an older page without the box (no choice sent) works as before", async () => {
    await agreeAndPayAction(8, payToken(8), true);
    expect(params().get("xAmount")).toBe("178.41");
  });
});
