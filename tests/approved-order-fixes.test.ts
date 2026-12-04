import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Approved order fixes (Hark for Abraham, Dec 1, 2026, 10:32 PM ET): Q66 to Q69, and Q71 (new orders start at 11001). */
const mail = vi.hoisted(() => ({ sent: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ops-alerts", () => ({ alertOwner: async (subject: string, body: string) => { mail.sent.push(`${subject}\n${body}`); return true; } }));

import { db, schema } from "@/lib/db";
import { eq, sql } from "drizzle-orm";
import { runDataFixes, withTime } from "@/lib/data-fixes";
import { SETTING_DEFAULTS } from "@/lib/settings";

const at = async (id: number, v: Partial<typeof schema.orders.$inferInsert>) => {
  await db.execute(sql`SELECT setval(pg_get_serial_sequence('orders', 'id'), ${id - 1}, true)`);
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2026-12-06", pickupDate: "2026-12-07", subtotalCents: 20000, totalCents: 21625, paidCents: 0, deliveryAddress: "1 Df Ln, Monroe NY", ...v }).returning();
  expect(o.id).toBe(id);
  return o;
};
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
let cust = 0;

beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ name: "Old Name", phone: "+18455550188" }).returning();
  cust = c.id;
  await at(68, { status: "CANCELLED", paidCents: 30000, customerId: c.id });
  await db.insert(schema.bookEntries).values({ entryDate: "2026-11-20", kind: "income", category: "Bookings", amountCents: 30000, rentalCents: 30000, method: "check", orderId: 68, source: "auto" });
  await at(82, { customerId: c.id });
  // Saturday Dec 5, 2026: the Mutze rule's time (Rabbeinu Tam + 150 minutes)
  await at(94, { eventDate: "2026-12-05", pickupDate: "2026-12-06", deliveryTime: "Mutze Shabbos, delivery from 7:12 PM", paidCents: 21625 });
  await at(95, { status: "CANCELLED", paidCents: 20000, customerId: c.id });
  await db.insert(schema.bookEntries).values({ entryDate: "2026-11-25", kind: "income", category: "Bookings", amountCents: 20000, rentalCents: 20000, method: "cash", orderId: 95, source: "auto" });
  await at(96, { status: "NEEDS_ATTENTION", totalCents: 4247, subtotalCents: 4000, paidCents: 1000, customerId: c.id });
});

describe("the approved order fixes", () => {
  it("run once, each as described", async () => {
    const out = await runDataFixes();
    expect(out).toHaveLength(6);
    // Q66: order 1096 gets the $10 card charge; balance $22.47; waits for the rest
    const o96 = await get(96);
    expect(o96.paidCents).toBe(2000);
    expect((o96.totalCents ?? 0) - o96.paidCents).toBe(2247);
    expect(o96.status).toBe("PENDING_PAYMENT");
    expect(out[0]).toContain("Balance now $22.47. No payment link was sent.");
    // Q67: cancelled order 1095 loses the $200 "cash"; Books reversed
    expect((await get(95)).paidCents).toBe(0);
    const b95 = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, 95));
    expect(b95.reduce((t, b) => t + b.amountCents, 0)).toBe(0);
    // Q68: 1082's customer renamed; 1068's $300 check void, no refund
    const [c] = await db.select().from(schema.customers).where(eq(schema.customers.id, cust));
    expect(c.name).toBe("Gedalye Szegedin");
    const o68 = await get(68);
    expect(o68.paidCents).toBe(0);
    expect(o68.refundedCents ?? 0).toBe(0);
    expect(o68.notes).toContain("the $300.00 check is void, it was not a real payment; no refund");
    // Q69: 1094's Mutze Shabbos time follows the rule (8:10 PM on Dec 5, 2026 with the default 150 minutes)
    expect(Number(SETTING_DEFAULTS.staffMutzeDeliveryAfterMin)).toBe(150);
    expect((await get(94)).deliveryTime).toMatch(/^Mutze Shabbos, delivery from \d{1,2}:\d{2} PM$/);
    expect((await get(94)).deliveryTime).not.toBe("Mutze Shabbos, delivery from 7:12 PM");
    expect(out[4]).toBe(`Order 1094: Mutze Shabbos delivery time "Mutze Shabbos, delivery from 7:12 PM" changed to "Mutze Shabbos, delivery from 8:10 PM"`);
    // P2 (b), Dec 3, 2026: the billing-address box is already shown (unchecked): nothing changed
    expect(out[5]).toBe("Billing-address box on the payment link: already shown (unchecked); nothing changed.");
    // the Owner gets one email with the list
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]).toContain("No customer was messaged, no card was charged or refunded, and no payment link was sent.");
  });
  it("never run twice", async () => {
    expect(await runDataFixes()).toEqual([]);
    expect((await get(96)).paidCents).toBe(2000);
  });
  it("change nothing when an order is not as described", async () => {
    const { DATA_FIXES } = await import("@/lib/data-fixes");
    const q66 = DATA_FIXES[0];
    expect(await q66.run()).toBe("Order 1096: not changed. The balance is $22.47, not $32.47, so the $10 may already be recorded.");
    expect((await get(96)).paidCents).toBe(2000);
  });
  it("P2 (b): a hidden billing-address box is shown again, unchecked; any other choice is left alone", async () => {
    const { DATA_FIXES } = await import("@/lib/data-fixes");
    const { saveSetting, getSettings } = await import("@/lib/settings");
    const p2 = DATA_FIXES.find((f) => f.key === "2026-12-03-p2-billing-box")!;
    await saveSetting("payLinkBillingBox" as never, "hidden" as never, null);
    expect(await p2.run()).toBe("Billing-address box on the payment link: was hidden, now shown (unchecked by default).");
    expect(((await getSettings()) as Record<string, unknown>).payLinkBillingBox).toBe("unchecked");
    await saveSetting("payLinkBillingBox" as never, "prechecked" as never, null);
    expect(await p2.run()).toBe("Billing-address box on the payment link: already shown (prechecked); nothing changed.");
    expect(((await getSettings()) as Record<string, unknown>).payLinkBillingBox).toBe("prechecked");
  });
  it("only the time changes in the saved text", () => {
    expect(withTime("Mutze Shabbos, delivery from 7:12 PM", "8:10 PM")).toBe("Mutze Shabbos, delivery from 8:10 PM");
    expect(withTime("7:12 PM", "8:10 PM")).toBe("8:10 PM");
  });
  it("run during the live deploy only, after the database updates, never stopping it", () => {
    // WF-6 (Dec 3, 2026): the steps are in scripts/vercel-build.mjs; data fixes run after the seed and never stop the deploy
    const vb = readFileSync("scripts/vercel-build.mjs", "utf8");
    expect(vb).toContain('["tsx scripts/seed.ts", false],\n  ["tsx scripts/data-fixes.ts", true],');
    expect(readFileSync("scripts/data-fixes.ts", "utf8")).toContain("dbWriteSkipReason()");
  });
});

describe("Q71: new orders start at 11001; existing orders keep their numbers", () => {
  it("the next new order is number 11001", async () => {
    const fresh = await (await import("./helpers/memory-db")).createMemoryDb();
    const [o] = await fresh.db.insert(fresh.schema.orders).values({ status: "HOLD", channel: "POS", eventDate: "2026-12-06", pickupDate: "2026-12-07", subtotalCents: 1, deliveryAddress: "x" }).returning();
    const { orderNumber } = await import("@/lib/order-number");
    expect(orderNumber(o.id)).toBe("11001");
    expect(orderNumber(96)).toBe("1096");
    const { orderIdFromParam, orderPath } = await import("@/lib/order-path");
    expect(orderIdFromParam("11001")).toBe(10001);
    expect(orderPath(10001)).toBe("/admin/orders/11001");
    process.env.AUTH_SECRET ||= "test-secret-for-order-fixes";
    const { payPageLink } = await import("@/lib/rental-terms");
    expect(payPageLink(10001)).toMatch(/\/pay\/11001\?t=/);
  });
});
