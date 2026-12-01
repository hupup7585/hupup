import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Decision 88 / D17 (Abraham, Nov 30, 2026, 9:14 PM ET; Hark Dec 1): a refund on a booking that stays booked is either
   1. "Refund Is Final" (the default, as before): balance due and Charge card now never ask for it again, or
   2. "Add Back to Balance Due": the refunded amount is owed again and Charge card now collects it.
   Example: paid $200, refund $20 with option 2: balance due $20. The choice is kept on the refund row and shown in the
   order's refund history. A cancelled booking's refund is always final. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { markPaid } from "@/lib/orders";
import { refundOrder, reverseFailedRefund } from "@/lib/refunds";
import { balanceDueCents, REFUND_BALANCE_LABEL } from "@/lib/balance-due";
import { chargeCardNowAction } from "@/app/admin/(app)/orders/actions";

const sola = () => (async () => new Response(JSON.stringify({ xResult: "A", xStatus: "Approved", xRefNum: `R${Math.random().toString(36).slice(2, 10)}` }))) as unknown as typeof fetch;
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
let n = 0;
/** A test booking: $200, paid in full by card (Sola), confirmed. */
async function paidBooking() {
  n++;
  const [cu] = await db.insert(schema.customers).values({ name: "Test Booking", phone: `+1845555${String(7000 + n)}`, isTest: true }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "PENDING_PAYMENT", channel: "POS", customerId: cu.id, eventDate: "2027-09-10", pickupDate: "2027-09-11", deliveryAddress: "12 Forest Road, Monroe", subtotalCents: 20000, totalCents: 20000, holdExpiresAt: new Date(Date.now() + 3600_000) })
    .returning();
  await markPaid(o.id, 20000, "sola", `88${n}0001`);
  expect((await get(o.id)).status).toBe("CONFIRMED");
  return o.id;
}

beforeAll(() => {
  process.env.SOLA_API_KEY = "sola_sandbox_key";
  process.env.SOLA_REFUND_MODE = "sandbox";
  process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
});

describe("decision 88: two choices when refunding a booking that stays booked", () => {
  it("option 1 (default, Refund Is Final): balance due stays $0 and Charge card now does not ask for it", async () => {
    const id = await paidBooking();
    const row = await refundOrder(id, 2000, null, sola());
    expect(row.balanceMode).toBe("final");
    const o = await get(id);
    expect([o.refundedCents, o.refundDueAgainCents, balanceDueCents(o)]).toEqual([2000, 0, 0]);
    expect(await chargeCardNowAction(id, "20.00")).toMatchObject({ ok: false, message: "Nothing left to pay" });
  });

  it("option 2 (Add Back to Balance Due): paid $200, refund $20, balance due $20; Charge card now collects it", async () => {
    const id = await paidBooking();
    const row = await refundOrder(id, 2000, null, sola(), "balance");
    expect(row.balanceMode).toBe("balance");
    let o = await get(id);
    expect([o.refundedCents, o.refundDueAgainCents, balanceDueCents(o)]).toEqual([2000, 2000, 2000]);
    expect(o.status).toBe("CONFIRMED");
    // never more than the balance due
    expect((await chargeCardNowAction(id, "20.01", { choice: "delivery" } as never)).message).toBe("The amount can't be more than the balance due ($20.00).");
    expect(await chargeCardNowAction(id, "20.00", { choice: "delivery" } as never)).toMatchObject({ ok: true });
    // the card payment arrives: recorded as a normal payment (not "a second payment ... refund it"), balance $0
    const paid = await markPaid(id, 2000, "sola", `88${n}0002`);
    expect(paid && "overpaid" in paid).toBe(false);
    o = await get(id);
    expect([o.paidCents, balanceDueCents(o), o.status]).toEqual([22000, 0, "CONFIRMED"]);
    expect(o.notes ?? "").not.toMatch(/refund it/);
    expect(await chargeCardNowAction(id, "1.00")).toMatchObject({ ok: false, message: "Nothing left to pay" });
  });

  it("the choice is kept on the refund row and in the audit log", async () => {
    const id = await paidBooking();
    await refundOrder(id, 1000, null, sola(), "balance");
    await refundOrder(id, 500, null, sola());
    const rows = await db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.orderId, id));
    expect(rows.map((r) => [r.amountCents, r.balanceMode]).sort()).toEqual([[1000, "balance"], [500, "final"]].sort());
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, String(id)));
    expect(log.filter((l) => l.action === "payment.refunded").map((l) => (l.after as { balanceMode: string }).balanceMode).sort()).toEqual(["balance", "final"]);
    expect(balanceDueCents(await get(id))).toBe(1000);
  });

  it("a cancelled booking's refund is always final", async () => {
    const id = await paidBooking();
    await db.update(schema.orders).set({ status: "CANCELLED" }).where(eq(schema.orders.id, id));
    const row = await refundOrder(id, 2000, null, sola(), "balance");
    expect(row.balanceMode).toBe("final");
    expect((await get(id)).refundDueAgainCents).toBe(0);
  });

  it("an added-back refund that later fails at Stripe is no longer owed again", async () => {
    const id = await paidBooking();
    const [r] = await db.insert(schema.orderRefunds).values({ orderId: id, amountCents: 2000, stripeRefundId: "re_d88", status: "succeeded", provider: "stripe", balanceMode: "balance" }).returning();
    await db.update(schema.orders).set({ refundedCents: 2000, refundDueAgainCents: 2000 }).where(eq(schema.orders.id, id));
    await reverseFailedRefund("re_d88", "card closed", null);
    const o = await get(id);
    expect([o.refundedCents, o.refundDueAgainCents, balanceDueCents(o)]).toEqual([0, 0, 0]);
    expect(r.id).toBeGreaterThan(0);
  });

  it("labels (Title Case) and the refund history column on the order page", () => {
    expect(REFUND_BALANCE_LABEL).toEqual({ final: "Refund Is Final", balance: "Add Back to Balance Due" });
    const panel = readFileSync("src/app/admin/(app)/orders/[id]/RefundPanel.tsx", "utf8");
    expect(panel).toContain('<th className="th">Balance Due</th>');
    expect(panel).toContain("data-refund-balance-mode");
    expect(panel).toContain('useState<RefundBalanceMode>("final")');
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain("balance: REFUND_BALANCE_LABEL[refundBalanceMode(r.balanceMode)]");
  });
});
