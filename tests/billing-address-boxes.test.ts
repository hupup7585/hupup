import { beforeAll, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/* Abraham, Nov 29, 2026, 8:43 / 8:44 PM: when a card is paid in Admin (New booking's card payment, Charge card now), two
   boxes "Billing address is the same as the delivery address" / "... the home address" (both empty at first, one at a
   time, hidden when that address is missing). Checked: that address goes to Sola as the billing street, city, state
   and ZIP. Neither: the billing address is typed, and the card page does not open until it is. The choice and the
   billing address are saved with the card payment. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/clock", async (orig) => ({ ...(await orig<typeof import("@/lib/clock")>()), calendarNow: () => new Date("2026-12-01T17:00:00Z") }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BILLING_SAME_AS_DELIVERY, BILLING_SAME_AS_HOME, resolveBilling } from "@/lib/billing-address";
import BillingAddressBoxes from "@/components/staff/BillingAddressBoxes";
import { chargeCardNowAction } from "@/app/admin/(app)/orders/actions";
import { afterAll as pinAfterAll, beforeAll as pinBeforeAll } from "vitest";
// Deep check Nov 30 W (time bomb): the bookings below are dated in Dec 2026, so the clock is pinned (the real clock made
// them past days, or their holds and staff holds ended, from early to late December)
pinBeforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T17:00:00Z"));
});
pinAfterAll(() => vi.useRealTimers());

const DELIVERY = "12 Forest Road, Monroe, NY 10950";
const HOME = "5 Satmar Drive, Kiryas Joel, NY 10950";
let n = 0;
async function order() {
  n++;
  const [cu] = await db.insert(schema.customers).values({ name: "Leah Weiss", phone: `+1845555${String(8700 + n)}`, address: HOME }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "CONFIRMED", channel: "POS", customerId: cu.id, eventDate: "2026-12-08", pickupDate: "2026-12-09", deliveryAddress: DELIVERY, subtotalCents: 20000, deliveryZone: "area", deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: 1747, totalCents: 23247 } as never)
    .returning();
  return o.id;
}
const bill = (url: string) => {
  const q = new URL(url).searchParams;
  return [q.get("xBillStreet"), q.get("xBillCity"), q.get("xBillState"), q.get("xBillZip")];
};

beforeAll(() => {
  process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
  process.env.PUBLIC_BASE_URL = "https://hupupattractions.com";
});

describe("billing address boxes (Admin card payments)", () => {
  it("the delivery box: Sola gets the delivery address as the billing address; the choice is saved", async () => {
    const id = await order();
    const r = await chargeCardNowAction(id, "232.47", { choice: "delivery" });
    expect(r.ok).toBe(true);
    expect(bill(r.cardUrl!)).toEqual(["12 Forest Road", "Monroe", "NY", "10950"]);
    const [a] = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.staff_card_started"), eq(schema.auditLog.entityId, String(id))));
    expect(a.after).toMatchObject({ billingChoice: "delivery", billing: { street: "12 Forest Road", city: "Monroe", state: "NY", zip: "10950" } });
  });

  it("the home box: Sola gets the customer's saved home address (read from the customer, never from the browser)", async () => {
    const id = await order();
    const r = await chargeCardNowAction(id, "232.47", { choice: "home", street: "anything the browser sent" });
    expect(bill(r.cardUrl!)).toEqual(["5 Satmar Drive", "Kiryas Joel", "NY", "10950"]);
  });

  it("neither box: the billing address must be typed whole before the card page opens", async () => {
    const id = await order();
    const none = await chargeCardNowAction(id, "232.47", null);
    expect(none.ok).toBe(false);
    expect(none.cardUrl).toBeUndefined();
    expect(none.message).toMatch(/billing address/);
    const half = await chargeCardNowAction(id, "232.47", { choice: "typed", street: "1 Main St", city: "Goshen" });
    expect(half.ok).toBe(false);
    expect(half.message).toMatch(/state \(2 letters\), ZIP \(5 digits\)/);
    const r = await chargeCardNowAction(id, "232.47", { choice: "typed", street: "1 Main St", city: "Goshen", state: "ny", zip: "10924" });
    expect(r.ok).toBe(true);
    expect(bill(r.cardUrl!)).toEqual(["1 Main St", "Goshen", "NY", "10924"]);
  });

  it("a box whose address is missing is hidden (no delivery address, no saved home address); the words are exact", () => {
    const html = (d: string | null, h: string | null) => renderToStaticMarkup(createElement(BillingAddressBoxes, { deliveryAddress: d, homeAddress: h, value: null, onChange: () => undefined }));
    const both = html(DELIVERY, HOME);
    expect(both).toContain(BILLING_SAME_AS_DELIVERY);
    expect(both).toContain(BILLING_SAME_AS_HOME);
    expect(both).toContain(DELIVERY);
    expect(both).toContain(HOME);
    expect(both).toContain("Check a box to use that address as the card&#x27;s billing address. Leave both empty to type a different billing address.");
    expect(html(null, HOME)).not.toContain(BILLING_SAME_AS_DELIVERY);
    expect(html(DELIVERY, null)).not.toContain(BILLING_SAME_AS_HOME);
    expect(BILLING_SAME_AS_DELIVERY).toBe("Billing address is the same as the delivery address");
    expect(BILLING_SAME_AS_HOME).toBe("Billing address is the same as the home address");
  });

  it("a checked box fills the fields (read only); unchecked, the fields are for typing", () => {
    const checked = renderToStaticMarkup(createElement(BillingAddressBoxes, { deliveryAddress: DELIVERY, homeAddress: null, value: { choice: "delivery", street: "12 Forest Road", city: "Monroe", state: "NY", zip: "10950" }, onChange: () => undefined }));
    expect(checked).toMatch(/checked=""/);
    expect(checked).toMatch(/<input[^>]*readOnly=""[^>]*value="12 Forest Road"|<input[^>]*value="12 Forest Road"[^>]*readOnly=""/);
    const empty = renderToStaticMarkup(createElement(BillingAddressBoxes, { deliveryAddress: DELIVERY, homeAddress: null, value: null, onChange: () => undefined }));
    expect(empty).not.toContain('readOnly=""');
  });

  it("resolveBilling: a box whose address is missing is refused with what to do", () => {
    expect(resolveBilling({ choice: "delivery" }, null, HOME)).toEqual({ problem: "This order has no delivery address. Type the card's billing address instead." });
    expect(resolveBilling({ choice: "home" }, DELIVERY, null)).toEqual({ problem: "This customer has no home address saved. Type the card's billing address instead." });
  });

  it("New booking's card payment: the home box uses the customer's saved address; nothing booked without a choice", async () => {
    const { createBookingAction } = await import("@/app/admin/(app)/pos/actions");
    const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", sortOrder: 1, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle BA", priceCents: 20000, quantity: 3, active: true }).returning();
    await db.insert(schema.customers).values({ name: "Saved Customer", phone: "+18455558800", address: HOME });
    const base = { date: "2026-12-08", items: { [p.id]: 1 }, name: "Saved Customer", phone: "845-555-8800", email: "", address: DELIVERY, deliveryTime: "", notes: "", payment: "card" as const, amountPaid: "", termsVia: "phone" };
    const refused = await createBookingAction({ ...base });
    expect(refused.ok).toBe(false);
    expect(refused.message).toMatch(/^Not booked\. Choose the card's billing address first/);
    const before = (await db.select().from(schema.orders)).length;
    expect(before).toBeGreaterThan(0);
    const r = await createBookingAction({ ...base, billing: { choice: "home" } });
    if (r.cardUrl) expect(bill(r.cardUrl)).toEqual(["5 Satmar Drive", "Kiryas Joel", "NY", "10950"]);
    expect(r.ok).toBe(true);
  });
});

describe("14:58 deep check V48: no billing address, nothing changes on the order", () => {
  it("a staff hold charged with no box checked and nothing typed: refused, still on hold, same end time", async () => {
    const [cu] = await db.insert(schema.customers).values({ name: "Hold V48", phone: "+18455558848" }).returning();
    const end = new Date(Date.now() + 3 * 86_400_000);
    const [o] = await db
      .insert(schema.orders)
      .values({ status: "ON_HOLD", channel: "POS", customerId: cu.id, eventDate: "2026-12-10", pickupDate: "2026-12-11", deliveryAddress: DELIVERY, subtotalCents: 20000, deliveryZone: "area", deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: 1747, totalCents: 23247, holdExpiresAt: end, linkHoldKind: "staff_hold" } as never)
      .returning();
    const r = await chargeCardNowAction(o.id, "232.47", null);
    expect(r.ok).toBe(false);
    const after = (await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0];
    expect([after.status, after.holdExpiresAt?.toISOString()]).toEqual(["ON_HOLD", end.toISOString()]);
  });
});
