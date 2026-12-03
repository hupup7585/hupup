import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * New plan WF-17 (Website-First p6 §5; plan item 14): "An order can't jump from Held to Picked Up; the refusal is
 * logged." Switch orderStatusRulesOn, Off = today (any change accepted). The allowed table holds every change the code
 * makes today, so the real flows run with the switch On and none is refused: each change they make (the database
 * trigger's status history) is checked against the table.
 */
const who = vi.hoisted(() => ({ userId: null as number | null }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  requireAdmin: async () => ({ userId: who.userId, role: "owner", name: "Dina Owner" }),
  requireOwner: async () => ({ userId: who.userId, role: "owner", name: "Dina Owner" }),
  requireStaff: async () => ({ userId: who.userId, role: "owner", name: "Dina Owner" }),
  currentStaff: async () => ({ userId: who.userId, role: "owner", name: "Dina Owner" }),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true, emailed: false, message: "" }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 0, kind: "area" }) }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { ORDER_STATUSES, type OrderStatus } from "@/lib/db/schema";
import { addDays, todayISO } from "@/lib/dates";
import { createOrderWithItems, markPaid, releaseExpired, setOrderStatus } from "@/lib/orders";
import { ensurePriced } from "@/lib/order-pricing";
import { expireStaffHolds, putOnHold, releaseHold } from "@/lib/staff-hold";
import { sendPayLinkAction, updateStatusAction } from "@/app/admin/(app)/orders/actions";
import { markDoneAction } from "@/app/admin/deliveries/actions";
import { ALLOWED, REFUSED_REASON, isAllowedChange, statusChangeRefusal } from "@/lib/order-status-rules";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";

let castle = 0;
let n = 0;
const TODAY = todayISO();
const TOMORROW = addDays(TODAY, 1);
const on = (v: boolean) => saveSetting("orderStatusRulesOn" as never, v as never);
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const refusals = async (id?: number) => db.select().from(schema.auditLog).where(id ? and(eq(schema.auditLog.action, "order.status_refused"), eq(schema.auditLog.entityId, String(id))) : eq(schema.auditLog.action, "order.status_refused"));
const ids: number[] = [];

async function order(status: OrderStatus, opts: { day?: string; pickup?: string; holdMinutes?: number } = {}) {
  n++;
  const r = await createOrderWithItems({
    items: [{ productId: castle, qty: 1 }],
    eventDate: opts.day ?? TODAY,
    pickupDate: opts.pickup ?? TOMORROW,
    channel: "POS",
    status,
    holdExpiresAt: opts.holdMinutes === undefined ? null : new Date(Date.now() + opts.holdMinutes * 60_000),
    customer: { name: "Leah Rules", phone: `+1845555${String(8000 + n)}`, address: "12 Forest Road, Monroe, NY 10950" },
  } as never);
  if (!r.ok) throw new Error(JSON.stringify(r));
  expect(await ensurePriced(r.orderId)).toBe(true);
  ids.push(r.orderId);
  return r.orderId;
}

beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret-that-is-long-enough-123";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  who.userId = (await db.insert(schema.adminUsers).values({ name: "Dina Owner", phone: "+18455550101", role: "owner" }).returning())[0].id;
  const [c] = await db.insert(schema.categories).values({ name: "Rules Castles", sortOrder: 1 }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Rules Castle", priceCents: 20000, quantity: 50, active: true }).returning())[0].id;
});

describe("WF-17: allowed status changes (orderStatusRulesOn, Off = today)", () => {
  it("is an Admin switch, Off to start; every pair of statuses is allowed or has a plain reason", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).orderStatusRulesOn).toBe(false);
    expect(configDefs().find((d) => d.key === "orderStatusRulesOn")?.type).toBe("bool");
    for (const from of ORDER_STATUSES)
      for (const to of ORDER_STATUSES) {
        if (from === to) continue;
        const allowed = ALLOWED[from].includes(to);
        expect(allowed || Boolean(REFUSED_REASON[`${from}>${to}`]), `${from} -> ${to}`).toBe(true);
        expect(allowed && Boolean(REFUSED_REASON[`${from}>${to}`]), `${from} -> ${to} both allowed and refused`).toBe(false);
      }
    expect(statusChangeRefusal("HOLD", "PICKED_UP")).toMatch(/^An order cannot go from Held to Picked Up\. /);
    expect(statusChangeRefusal("CANCELLED", "DELIVERED")).toBeNull(); // M57, audit D
    expect(statusChangeRefusal("CONFIRMED", "DELIVERED")).toBeNull();
  });

  it("Off: a skipping jump is accepted as today and nothing is logged", async () => {
    await on(false);
    const id = await order("CANCELLED");
    expect((await updateStatusAction(id, "DELIVERED")).ok).toBe(true); // a cancelled order brought back straight to Delivered (M57)
    expect((await get(id)).status).toBe("DELIVERED");
    expect(await refusals()).toEqual([]);
  });

  it("On: booking -> payment -> delivered -> picked up (Admin buttons and Deliveries)", async () => {
    await on(true);
    const a = await order("PENDING_PAYMENT", { holdMinutes: 30 });
    await markPaid(a, (await get(a)).totalCents!, "sola", "R17A1");
    expect((await get(a)).status).toBe("CONFIRMED");
    expect(await updateStatusAction(a, "DELIVERED")).toEqual({ ok: true, message: "Status updated" });
    // one step back after a mis-click (Delivered -> Confirmed), then on again
    expect((await updateStatusAction(a, "CONFIRMED")).ok).toBe(true);
    expect((await updateStatusAction(a, "DELIVERED")).ok).toBe(true);
    expect(await updateStatusAction(a, "PICKED_UP")).toEqual({ ok: true, message: "Status updated" });
    const b = await order("PENDING_PAYMENT", { holdMinutes: 30 });
    await markPaid(b, (await get(b)).totalCents!, "cash", null);
    expect((await markDoneAction(b, "delivery")).ok).toBe(true);
    expect((await markDoneAction(b, "pickup")).ok).toBe(true);
    expect((await get(b)).status).toBe("PICKED_UP");
    // a partly paid order delivered from Deliveries, then the balance link on a confirmed paid order
    const c = await order("PENDING_PAYMENT");
    await db.update(schema.orders).set({ paidCents: 1000, holdExpiresAt: null }).where(eq(schema.orders.id, c));
    expect((await markDoneAction(c, "delivery")).ok).toBe(true);
    const d = await order("PENDING_PAYMENT", { holdMinutes: 30 });
    await markPaid(d, (await get(d)).totalCents!, "cash", null);
    await db.update(schema.orders).set({ totalCents: (await get(d)).totalCents! + 2500 }).where(eq(schema.orders.id, d));
    expect((await sendPayLinkAction(d)).ok).toBe(true);
    expect((await get(d)).status).toBe("PENDING_PAYMENT");
  });

  it("On: hold expiry, a late payment, and cancel", async () => {
    await on(true);
    const cart = await order("HOLD", { holdMinutes: -5 });
    const link = await order("PENDING_PAYMENT", { holdMinutes: -5 });
    expect(await releaseExpired()).toBeGreaterThanOrEqual(2);
    expect((await get(cart)).status).toBe("CANCELLED");
    expect((await get(link)).status).toBe("CANCELLED");
    // paid after the hold ended, the items still free: confirmed
    await markPaid(link, (await get(link)).totalCents!, "sola", "R17L1");
    expect((await get(link)).status).toBe("CONFIRMED");
    const x = await order("CONFIRMED", { day: addDays(TODAY, 10), pickup: addDays(TODAY, 11) });
    expect((await updateStatusAction(x, "CANCELLED", "Customer called to cancel")).ok).toBe(true);
    expect((await get(x)).status).toBe("CANCELLED");
  });

  it("On: staff hold, its payment link and its end; released early", async () => {
    await on(true);
    const a = await order("PENDING_PAYMENT", { day: addDays(TODAY, 12), pickup: addDays(TODAY, 13), holdMinutes: 30 });
    expect((await putOnHold(a, new Date(Date.now() + 3_600_000), who.userId)).ok).toBe(true);
    expect((await get(a)).status).toBe("ON_HOLD");
    expect((await sendPayLinkAction(a)).ok).toBe(true);
    expect((await get(a)).status).toBe("PENDING_PAYMENT");
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, a));
    await expireStaffHolds();
    expect((await get(a)).status).toBe("HOLD_EXPIRED");
    expect((await putOnHold(a, new Date(Date.now() + 3_600_000), who.userId)).ok).toBe(true);
    expect((await releaseHold(a, who.userId)).ok).toBe(true);
    expect((await get(a)).status).toBe("HOLD_EXPIRED");
    const b = await order("HOLD", { day: addDays(TODAY, 12), pickup: addDays(TODAY, 13), holdMinutes: 30 });
    expect((await putOnHold(b, new Date(Date.now() + 3_600_000), who.userId)).ok).toBe(true);
    await markPaid(b, (await get(b)).totalCents!, "cash", null);
    expect((await get(b)).status).toBe("CONFIRMED");
  });

  it("On: needs attention (paid short), then confirmed by staff; the Owner's review of a paid-after-cut-off order", async () => {
    await on(true);
    const a = await order("PENDING_PAYMENT", { day: addDays(TODAY, 14), pickup: addDays(TODAY, 15), holdMinutes: 30 });
    await markPaid(a, 1000, "cash", null);
    expect((await get(a)).status).toBe("NEEDS_ATTENTION");
    expect((await updateStatusAction(a, "CONFIRMED", "Paying the rest on delivery")).ok).toBe(true);
    expect((await get(a)).status).toBe("CONFIRMED");
    await setOrderStatus(a, "NEEDS_ATTENTION", {}, { reason: "Paid after the cut-off" });
    await setOrderStatus(a, "CANCELLED", { holdExpiresAt: null }, { reason: "Cancelled by the Owner" });
    expect((await get(a)).status).toBe("CANCELLED");
  });

  it("On: no flow above was refused, and every change they made is in the allowed table", async () => {
    expect(await refusals()).toEqual([]);
    const flowIds = ids.slice(1); // the first order is the Off test's skipping jump
    const hist = await db.select().from(schema.orderStatusHistory);
    const changes = hist.filter((h) => flowIds.includes(h.orderId) && h.fromStatus && h.fromStatus !== h.toStatus).map((h) => `${h.fromStatus}>${h.toStatus}`);
    expect(changes.length).toBeGreaterThan(15);
    expect(changes.filter((c) => !isAllowedChange(c.split(">")[0], c.split(">")[1]))).toEqual([]);
  });

  it("On: Held -> Picked Up and Hold Expired -> Held (the re-activation path, audit D) are refused and logged; nothing changes", async () => {
    await on(true);
    const held = await order("HOLD", { holdMinutes: 30 });
    const r = await updateStatusAction(held, "PICKED_UP");
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/^An order cannot go from Held to Picked Up\./);
    expect((await get(held)).status).toBe("HOLD");
    const [row] = await refusals(held);
    expect(row).toMatchObject({ userId: who.userId, entityType: "order", after: { from: "HOLD", to: "PICKED_UP", via: "admin" } });
    // audit D: the re-activation path wrote the status before the rules saw it, so this jump went through
    const ended = await order("HOLD_EXPIRED");
    expect((await updateStatusAction(ended, "HOLD")).message).toMatch(/^An order cannot go from Hold Expired to Held\./);
    expect((await get(ended)).status).toBe("HOLD_EXPIRED");
    expect(await refusals(ended)).toHaveLength(1);
    // M57: a cancelled order brought straight back to Delivered is a supported flow, so the rules allow it
    expect(isAllowedChange("CANCELLED", "DELIVERED")).toBe(true);
    // the order service refuses the same jump (no change, logged)
    expect(await setOrderStatus(held, "PICKED_UP")).toMatchObject({ ok: false });
    expect((await get(held)).status).toBe("HOLD");
    expect(await refusals(held)).toHaveLength(2);
  });
});
