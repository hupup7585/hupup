import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Order 1096 (Hark, Nov 29, 2026, 8:13 PM): a payment recorded on an order whose staff hold had NOT ended (until Fri
   Dec 11) showed "Needs staff attention: this customer paid after the hold ended, and another customer had booked the
   items ... The customer was emailed" and "The items are free again now". It was a short payment (less than the
   total), not a late one: the order page showed the late-payment box for every Needs attention order. Now the box says
   the real reason, and a payment on a hold that is still on, or on items still free, never takes the late path or
   emails the customer. */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async (to: string, subject: string, body: string) => (h.emails.push({ to, subject, body }), { sent: true }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/clock", async (orig) => ({ ...(await orig<typeof import("@/lib/clock")>()), calendarNow: () => new Date("2026-12-01T17:00:00Z") }));

import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { afterAll as pinAfterAll, beforeAll as pinBeforeAll } from "vitest";
// Deep check Nov 30 W (time bomb): the bookings below are dated in Dec 2026, so the clock is pinned (the real clock made
// them past days, or their holds and staff holds ended, from early to late December)
pinBeforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T17:00:00Z"));
});
pinAfterAll(() => vi.useRealTimers());

const LATE_TAKEN = /after the hold ended; the items were taken/i;
async function reasonOf(id: number) {
  const [r] = await db.select({ reason: schema.orderStatusHistory.reason }).from(schema.orderStatusHistory).where(and(eq(schema.orderStatusHistory.orderId, id), eq(schema.orderStatusHistory.toStatus, "NEEDS_ATTENTION"))).orderBy(desc(schema.orderStatusHistory.id)).limit(1);
  return r?.reason ?? "";
}
let n = 0;
async function staffHoldOrder(holdEnd: Date) {
  n++;
  const [c] = await db.insert(schema.categories).values({ name: `C${n}`, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle 1096-${n}`, priceCents: 20000, quantity: 1, active: true }).returning();
  const [cu] = await db.insert(schema.customers).values({ name: "Customer", phone: `+1845555${String(9100 + n)}`, email: `cust${n}@example.com` }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "ON_HOLD", channel: "POS", customerId: cu.id, eventDate: "2026-12-13", pickupDate: "2026-12-14", deliveryAddress: "12 Forest Road, Monroe", subtotalCents: 20000, deliveryZone: "area", deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: 1747, totalCents: 23247, holdExpiresAt: holdEnd, linkHoldKind: "staff_hold" } as never)
    .returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  return { id: o.id, productId: p.id, email: cu.email! };
}

describe("order 1096: a payment while the hold is still on never takes the late path", () => {
  it("staff hold until Dec 11, Charge card now $200, the $200 recorded by hand: no late path, no email to the customer", async () => {
    process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
    process.env.PUBLIC_BASE_URL = "https://hupupattractions.com";
    const { id, email } = await staffHoldOrder(new Date("2026-12-11T19:10:00Z"));
    const A = await import("@/app/admin/(app)/orders/actions");
    expect((await A.chargeCardNowAction(id, "200.00", { choice: "delivery" })).ok).toBe(true);
    const mid = (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
    expect([mid.status, mid.holdExpiresAt?.toISOString()]).toEqual(["PENDING_PAYMENT", "2026-12-11T19:10:00.000Z"]); // the hold is kept
    h.emails.length = 0;
    expect((await A.recordPaymentAction(id, "200.00", "sola", "11228462982")).ok).toBe(true);
    const o = (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
    expect([o.paidCents, o.status]).toEqual([20000, "PENDING_PAYMENT"]); // a partial staff chose: awaiting the rest
    expect(o.notes ?? "").not.toMatch(/after the hold ended/);
    expect(h.emails.filter((e) => e.to === email)).toEqual([]); // never "call customer service"
  });

  it("a short payment that is not a staff partial: Needs attention with its own reason, never the late-payment words", async () => {
    const { id, email } = await staffHoldOrder(new Date("2026-12-11T19:10:00Z"));
    const { markPaid } = await import("@/lib/orders");
    h.emails.length = 0;
    await markPaid(id, 10000, "cash", null);
    const o = (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
    expect(o.status).toBe("NEEDS_ATTENTION");
    const reason = await reasonOf(id);
    expect(reason).toMatch(/Paid \$100\.00 of \$232\.47/);
    expect(reason).not.toMatch(LATE_TAKEN);
    expect(h.emails.filter((e) => e.to === email)).toEqual([]);
  });

  it("a real late payment (hold ended, items booked by someone else): the late reason, and the customer is emailed", async () => {
    const { id, productId, email } = await staffHoldOrder(new Date(Date.now() - 60 * 60_000));
    await db.update(schema.orders).set({ status: "HOLD_EXPIRED" }).where(eq(schema.orders.id, id));
    const [other] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-12-13", pickupDate: "2026-12-14" } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: other.id, productId, qty: 1, unitPriceCents: 20000 });
    const { markPaid } = await import("@/lib/orders");
    h.emails.length = 0;
    await markPaid(id, 23247, "sola", "LATE1096");
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].status).toBe("NEEDS_ATTENTION");
    expect(await reasonOf(id)).toMatch(LATE_TAKEN);
    expect(h.emails.some((e) => e.to === email)).toBe(true);
  });

  it("the order page shows the late-payment box only for that reason; otherwise the real reason and what is still due", () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain("const lateTaken = /after the hold ended; the items were taken/i.test(reason);");
    const box = page.slice(page.indexOf("data-needs-attention"));
    expect(box.indexOf("{lateTaken ? (")).toBeLessThan(box.indexOf("This customer paid after the hold ended"));
    expect(box).toContain('{reason || "Check this order."}');
  });
});
