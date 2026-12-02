import { beforeAll, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";

/* Charge card now (Nov 29, 2026, 2:18 PM): a button on every saved order in Admin that opens Sola's secure card page
   for the balance due (or less), the same way New booking's card payment does it. Owner and Secretary only. Sola's
   notice records the payment once. Real sign-ins (Owner, Secretary, a driver) through the real auth checks. */
const h = vi.hoisted(() => ({ token: "", now: null as Date | null, texts: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "hup_admin" && h.token ? { value: h.token } : undefined), set: () => undefined, delete: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async (_t: string, b: string) => (h.texts.push(b), { sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/clock", async (orig) => ({ ...(await orig<typeof import("@/lib/clock")>()), calendarNow: () => h.now ?? new Date("2026-12-01T17:00:00Z") /* a Tuesday noon ET */ }));

import { and, eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { db, schema } from "@/lib/db";
import { hmac } from "@/lib/auth";
import { invoiceFor } from "@/lib/sola";
import { chargeCardNowAction, recordPaymentAction } from "@/app/admin/(app)/orders/actions";
import { POST as solaWebhook } from "@/app/api/sola/webhook/route";
import OrderActions from "@/app/admin/(app)/orders/[id]/OrderActions";

const PIN = "test-pin";
const sign = (f: Record<string, string>) => crypto.createHash("md5").update(Object.entries(f).map(([k, v]) => [k.toLowerCase(), v] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, v]) => v).join("") + PIN).digest("hex");
const post = (f: Record<string, string>) => solaWebhook(new Request("https://hupup.example/api/sola/webhook", { method: "POST", body: new URLSearchParams(f).toString(), headers: { "ck-signature": sign(f) } }));
const approved = (id: number, amount: string, ref: string) => post({ xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: invoiceFor(id), xAuthAmount: amount, xMaskedCardNumber: "4xxxxxxxxxxx1111", xRefNum: ref });
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const started = async (id: number) => db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.staff_card_started"), eq(schema.auditLog.entityId, String(id))));
const far = new Date(Date.now() + 365 * 86_400_000);
async function signIn(tag: string, userId: number | null) {
  const token = `cc-${tag}`;
  await db.insert(schema.adminSessions).values({ userId, method: "sms_code", tokenHash: hmac(token), expiresAt: far });
  h.token = token;
}
let n = 0;
async function order(status: string, opts: { paid?: number; holdMs?: number | null; total?: number } = {}) {
  n++;
  const [c] = await db.insert(schema.categories).values({ name: `Cat ${n}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${n}`, priceCents: 20000, quantity: 1 }).returning();
  const [cu] = await db.insert(schema.customers).values({ name: "Leah Weiss", phone: `+1845555${String(7000 + n)}`, email: `leah${n}@example.com` }).returning();
  const total = opts.total ?? 23247;
  const [o] = await db
    .insert(schema.orders)
    .values({ status, channel: "POS", customerId: cu.id, eventDate: "2027-07-13", pickupDate: "2027-07-14", deliveryAddress: "12 Forest Road, Monroe", subtotalCents: 20000, deliveryZone: "area", deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: total - 21500, totalCents: total, paidCents: opts.paid ?? 0, holdExpiresAt: opts.holdMs == null ? null : new Date(Date.now() + opts.holdMs) } as never)
    .returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  return { id: o.id, productId: p.id };
}

let secretary = 0;
let driver = 0;
beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_WEBHOOK_PIN = PIN;
  process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
  const [s] = await db.insert(schema.adminUsers).values({ name: "Office CC", phone: "+18455550801", role: "secretary", active: true }).returning();
  const [d] = await db.insert(schema.adminUsers).values({ name: "Driver CC", phone: "+18455550802", role: "delivery", active: true }).returning();
  secretary = s.id;
  driver = d.id;
  await signIn("owner", null);
});

describe("Charge card now", () => {
  it("defaults to the balance due: Sola's card page for this order and amount, prefilled, with an audit entry", async () => {
    const { id } = await order("PENDING_PAYMENT", { paid: 5000, holdMs: 600_000 });
    const r = await chargeCardNowAction(id, "182.47", { choice: "delivery" });
    expect(r.ok).toBe(true);
    expect(r.cardCents).toBe(18247);
    const u = new URL(r.cardUrl!);
    expect(u.searchParams.get("xAmount")).toBe("182.47");
    expect(u.searchParams.get("xInvoice")).toBe(invoiceFor(id));
    expect(u.searchParams.get("xName")).toBe("Leah Weiss");
    expect(r.message).toContain("Open the secure card page and enter the card");
    const a = await started(id);
    expect(a).toHaveLength(1);
    expect(a[0].userId).toBeNull(); // the Owner
    expect(a[0].after).toMatchObject({ cents: 18247, due: 18247, partial: false });
    expect(String((a[0].after as { at: string }).at)).toMatch(/ET$/);
  });
  it("a partial amount: the card page is for that amount; after Sola approves it the rest stays due", async () => {
    const { id } = await order("CONFIRMED");
    const r = await chargeCardNowAction(id, "100", { choice: "delivery" });
    expect(r.ok).toBe(true);
    expect(new URL(r.cardUrl!).searchParams.get("xAmount")).toBe("100.00");
    expect((await started(id))[0].after).toMatchObject({ cents: 10000, partial: true });
    expect(await (await approved(id, "100.00", "71001")).text()).toBe("ok");
    const o = await get(id);
    expect([o.paidCents, o.status, o.paymentMethod]).toEqual([10000, "CONFIRMED", "sola"]);
    expect((o.totalCents ?? 0) - o.paidCents).toBe(13247);
  });
  it("refuses more than the balance due, $0 and an empty amount (no card page, nothing logged)", async () => {
    const { id } = await order("PENDING_PAYMENT", { holdMs: 600_000 });
    for (const amt of ["232.48", "500", "0", "0.00", "", "abc", "-5"]) {
      const r = await chargeCardNowAction(id, amt);
      expect(r.ok, amt).toBe(false);
      expect(r.cardUrl).toBeUndefined();
    }
    expect((await chargeCardNowAction(id, "232.48", { choice: "delivery" })).message).toBe("The amount can't be more than the balance due ($232.47).");
    expect((await chargeCardNowAction(id, "0", { choice: "delivery" })).message).toBe("Enter an amount more than $0.00.");
    expect(await started(id)).toHaveLength(0);
  });
  it("nothing left to pay: refused", async () => {
    const { id } = await order("CONFIRMED", { paid: 23247 });
    expect(await chargeCardNowAction(id, "1", { choice: "delivery" })).toMatchObject({ ok: false, message: "Nothing left to pay" });
  });
  it("a cancelled order is refused", async () => {
    const { id } = await order("CANCELLED");
    const r = await chargeCardNowAction(id, "232.47", { choice: "delivery" });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/cancelled/);
    expect(await started(id)).toHaveLength(0);
  });
  it("a hold that expired is refused (Hold expired, and a staff hold whose time ran out)", async () => {
    const a = await order("HOLD_EXPIRED");
    expect((await chargeCardNowAction(a.id, "232.47", { choice: "delivery" })).message).toMatch(/hold on this order has ended/);
    const b = await order("ON_HOLD", { holdMs: -60_000 });
    expect((await chargeCardNowAction(b.id, "232.47", { choice: "delivery" })).message).toMatch(/hold on this order has ended/);
    expect((await get(b.id)).status).toBe("ON_HOLD");
  });
  it("a lapsed hold whose item was booked by someone else meanwhile is refused; a lapsed hold still free is held again", async () => {
    const t = await order("PENDING_PAYMENT", { holdMs: -60_000 });
    const [other] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-07-13", pickupDate: "2027-07-14" }).returning();
    await db.insert(schema.orderItems).values({ orderId: other.id, productId: t.productId, qty: 1, unitPriceCents: 20000 });
    const r = await chargeCardNowAction(t.id, "232.47", { choice: "delivery" });
    expect(r.ok).toBe(false);
    expect(r.message).toContain("booked by someone else");
    const f = await order("PENDING_PAYMENT", { holdMs: -60_000 });
    expect((await chargeCardNowAction(f.id, "232.47", { choice: "delivery" })).ok).toBe(true);
    expect((await get(f.id)).holdExpiresAt!.getTime()).toBeGreaterThan(Date.now());
  });
  it("a staff hold becomes waiting for payment and keeps its later end", async () => {
    const { id } = await order("ON_HOLD", { holdMs: 3 * 86_400_000 });
    const end = (await get(id)).holdExpiresAt!.getTime();
    expect((await chargeCardNowAction(id, "232.47", { choice: "delivery" })).ok).toBe(true);
    const o = await get(id);
    expect([o.status, o.holdExpiresAt!.getTime(), o.linkHoldKind]).toEqual(["PENDING_PAYMENT", end, "staff_hold"]);
  });
  it("confirmed (pay on delivery) and Needs attention orders with a balance due can be charged; their status stays", async () => {
    for (const s of ["CONFIRMED", "NEEDS_ATTENTION", "DELIVERED"]) {
      const { id } = await order(s, { paid: s === "NEEDS_ATTENTION" ? 10000 : 0 });
      const r = await chargeCardNowAction(id, s === "NEEDS_ATTENTION" ? "132.47" : "232.47", { choice: "delivery" });
      expect(r.ok, s).toBe(true);
      expect((await get(id)).status).toBe(s);
    }
  });
  it("a customer with no phone and no email can still be charged", async () => {
    const { id } = await order("CONFIRMED");
    const o = await get(id);
    await db.update(schema.customers).set({ phone: null, email: null } as never).where(eq(schema.customers.id, o.customerId!));
    expect((await chargeCardNowAction(id, "232.47", { choice: "delivery" })).ok).toBe(true);
  });
  it("Sola approves: recorded once as Card (Sola), Paid, with the paid text; a repeat notice and a hand record of the same Ref # add nothing", async () => {
    const { id } = await order("PENDING_PAYMENT", { holdMs: 600_000 });
    expect((await chargeCardNowAction(id, "232.47", { choice: "delivery" })).ok).toBe(true);
    h.texts.length = 0;
    expect(await (await approved(id, "232.47", "72001")).text()).toBe("ok");
    expect(await (await approved(id, "232.47", "72001")).text()).toMatch(/already recorded/);
    await recordPaymentAction(id, "232.47", "sola", "72001");
    const o = await get(id);
    expect([o.paidCents, o.status, o.paymentMethod, o.paymentResult]).toEqual([23247, "CONFIRMED", "sola", "approved"]);
    const books = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id));
    expect(books.filter((b) => b.kind === "income").reduce((t, b) => t + b.amountCents, 0)).toBe(23247);
    expect(h.texts.filter((t) => /#/.test(t)).length).toBeGreaterThanOrEqual(1); // the paid text went out
    // the customer also tries the old payment link after: nothing left to pay, so no new card page from Admin either
    expect(await chargeCardNowAction(id, "1", { choice: "delivery" })).toMatchObject({ ok: false, message: "Nothing left to pay" });
  });
  it("on Shabbes: refused, as the card page in New booking", async () => {
    const { id } = await order("CONFIRMED");
    h.now = new Date("2026-12-05T17:00:00Z"); // Saturday noon ET
    try {
      const r = await chargeCardNowAction(id, "232.47", { choice: "delivery" });
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/^Not charged\. Card payments are closed on /);
    } finally {
      h.now = null;
    }
  });
  it("a Secretary charges only with the Owner's Money and charges tick (Q61); the Delivery role is sent to its own screen and nothing happens", async () => {
    const { id } = await order("CONFIRMED");
    await signIn("sec", secretary);
    expect((await chargeCardNowAction(id, "232.47", { choice: "delivery" })).ok).toBe(false);
    expect(await started(id)).toHaveLength(0);
    await db.insert(schema.userPermissionOverrides).values({ userId: secretary, permission: "action:charge", allowed: true });
    expect((await chargeCardNowAction(id, "232.47", { choice: "delivery" })).ok).toBe(true);
    expect((await started(id))[0].userId).toBe(secretary);
    await signIn("drv", driver);
    await expect(chargeCardNowAction(id, "232.47", { choice: "delivery" })).rejects.toThrow("REDIRECT /admin/deliveries");
    expect(await started(id)).toHaveLength(1);
    await signIn("owner2", null);
  });
  it("the button and its explanation show only when the page allows it (never for Delivery)", () => {
    const base = { orderId: 1, status: "CONFIRMED" as const, due: 23247, hasPhone: true, deliveryAddress: "", deliveryTime: "", notes: "", holdExpiresAt: null };
    const on = renderToStaticMarkup(createElement(OrderActions, { ...base, canChargeCard: true }));
    expect(on).toContain("Charge Card Now");
    expect(on).toContain("Opens Sola&#x27;s secure card page for this order. Type the customer&#x27;s card there. The order shows Paid as soon as Sola approves it.");
    expect(on).toContain('value="232.47"');
    const off = renderToStaticMarkup(createElement(OrderActions, { ...base, canChargeCard: false }));
    expect(off).not.toContain("Charge card now");
  });
});
