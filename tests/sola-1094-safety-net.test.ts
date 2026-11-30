import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";

/* Order 1094 (Hark, Nov 29, 2026, 2:30 PM): an approved Sola card sale (invoice HU-1094, $232.47) never reached the
   order; Admin kept it "Not paid" and its hold would have been released at 2:39 PM. A rejected Sola notice was silent.
   Now: a rejected notice is logged and the Owner emailed; and before any hold is released, when the customer comes
   back from the card page, and when staff open the order, Sola's own report is checked and an approved sale for the
   order is recorded (once, never on an order already paid in full). Covers Charge card now too (same invoice). */
const h = vi.hoisted(() => ({ rows: [] as Record<string, string>[], fail: false, calls: 0, texts: [] as string[], emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async (_t: string, b: string) => (h.texts.push(b), { sent: true }), sendEmail: async (_to: string, s: string) => (h.emails.push(s), { sent: true }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/clock", async (orig) => ({ ...(await orig<typeof import("@/lib/clock")>()), calendarNow: () => new Date("2026-12-01T17:00:00Z") }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { invoiceFor } from "@/lib/sola";
import { releaseExpired } from "@/lib/orders";
import { expireStaffHolds } from "@/lib/staff-hold";
import { confirmFromSola } from "@/lib/sola-confirm";
import { chargeCardNowAction, recordPaymentAction } from "@/app/admin/(app)/orders/actions";
import { POST as solaWebhook } from "@/app/api/sola/webhook/route";

const PIN = "test-pin";
const sign = (f: Record<string, string>) => crypto.createHash("md5").update(Object.entries(f).map(([k, v]) => [k.toLowerCase(), v] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, v]) => v).join("") + PIN).digest("hex");
const post = (f: Record<string, string>, sig = sign(f)) => solaWebhook(new Request("https://hupup.example/api/sola/webhook", { method: "POST", body: new URLSearchParams(f).toString(), headers: { "ck-signature": sig } }));
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const sale = (id: number, amount: string, ref: string) => ({ xRefNum: ref, xAmount: amount, xEnteredDate: "2026-11-29 14:19:41", xInvoice: invoiceFor(id), xMaskedCardNumber: "4xxxxxxxxxxx1111", xCardType: "Visa", xResponseResult: "Approved" });
const income = async (id: number) => (await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id))).filter((b) => b.kind === "income").reduce((t, b) => t + b.amountCents, 0);
let n = 0;
async function order(status: string, opts: { paid?: number; holdMs?: number; staffHold?: boolean } = {}) {
  n++;
  const [c] = await db.insert(schema.categories).values({ name: `Cat ${n}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${n}`, priceCents: 20000, quantity: 1 }).returning();
  const [cu] = await db.insert(schema.customers).values({ name: "Shmiel K", phone: `+1845555${String(8000 + n)}` }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status, channel: "POS", customerId: cu.id, eventDate: "2027-08-10", pickupDate: "2027-08-11", deliveryAddress: "12 Forest Road, Monroe", subtotalCents: 20000, deliveryZone: "area", deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: 1747, totalCents: 23247, paidCents: opts.paid ?? 0, holdExpiresAt: new Date(Date.now() + (opts.holdMs ?? 600_000)), linkHoldKind: opts.staffHold ? "staff_hold" : "admin" } as never)
    .returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  return o.id;
}

beforeAll(() => {
  process.env.AUTH_SECRET = "test-secret";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_WEBHOOK_PIN = PIN;
  process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
  process.env.ADMIN_EMAIL = "owner@example.com";
  vi.stubGlobal("fetch", async (url: string) => {
    if (!String(url).includes("cardknox.com/reportjson")) throw new Error(`unexpected fetch ${url}`);
    h.calls++;
    return new Response(JSON.stringify(h.fail ? { xResult: "E", xError: "Sola is down" } : { xResult: "S", xReportData: h.rows }), { headers: { "Content-Type": "application/json" } });
  });
});
beforeEach(() => {
  process.env.SOLA_API_KEY = "test-key";
  h.rows = [];
  h.fail = false;
  h.calls = 0;
  h.texts.length = 0;
  h.emails.length = 0;
});

describe("order 1094: a Sola notice that is rejected is no longer silent", () => {
  it("a bad signature: 401, logged, and the Owner is emailed (the order is not touched)", async () => {
    const id = await order("PENDING_PAYMENT");
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const f = { xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: invoiceFor(id), xAuthAmount: "232.47", xRefNum: "11228112506" };
    const r = await post(f, "0".repeat(32));
    expect(r.status).toBe(401);
    expect(err.mock.calls.some((c) => String(c[0]).includes("refused") && String(c[0]).includes(invoiceFor(id)))).toBe(true);
    err.mockRestore();
    expect(h.emails.some((s) => s.includes("Sola payment notice was rejected"))).toBe(true);
    expect((await get(id)).paidCents).toBe(0);
  });
});

describe("order 1094: the safety net reads Sola's own report", () => {
  it("an approved sale for the order is recorded as Card (Sola), Paid, with the paid text and the books; checking again adds nothing", async () => {
    const id = await order("PENDING_PAYMENT");
    h.rows = [sale(id, "232.47", "11228112506")];
    expect(await confirmFromSola(id, { source: "test" })).toMatchObject({ result: "recorded", refs: ["11228112506"] });
    const o = await get(id);
    expect([o.paidCents, o.status, o.paymentMethod, o.solaRefNum, o.paymentResult]).toEqual([23247, "CONFIRMED", "sola", "11228112506", "approved"]);
    expect(await income(id)).toBe(23247);
    expect(h.texts.length).toBeGreaterThanOrEqual(1);
    expect((await confirmFromSola(id, { source: "test" })).result).toBe("none");
    // and Sola's own notice arriving late is the same payment
    expect(await (await post({ xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: invoiceFor(id), xAuthAmount: "232.47", xRefNum: "11228112506" })).text()).toMatch(/already recorded/);
    expect((await get(id)).paidCents).toBe(23247);
  });
  it("as order 1094: already recorded by hand (no reference) - never counted twice, noted once in the activity log", async () => {
    const id = await order("PENDING_PAYMENT");
    // the hand record on the live site at the time had no Sola reference field
    const { markPaid } = await import("@/lib/orders");
    await markPaid(id, 23247, "sola", null);
    h.rows = [sale(id, "232.47", "11228112507")];
    expect((await confirmFromSola(id, { source: "test" })).result).toBe("already_paid");
    expect((await confirmFromSola(id, { source: "test" })).result).toBe("already_paid");
    const o = await get(id);
    expect([o.paidCents, o.status]).toEqual([23247, "CONFIRMED"]);
    expect(await income(id)).toBe(23247);
    const noted = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "payment.sola_found_already_paid"), eq(schema.auditLog.entityId, String(id))));
    expect(noted).toHaveLength(1);
  });
  it("a hand record WITH the reference (U5) and then the report: the same payment", async () => {
    const id = await order("PENDING_PAYMENT");
    expect((await recordPaymentAction(id, "232.47", "sola", "11228119999")).ok).toBe(true);
    h.rows = [sale(id, "232.47", "11228119999")];
    expect((await confirmFromSola(id, { source: "test" })).result).toBe("none");
    expect((await get(id)).paidCents).toBe(23247);
  });
  it("only this order's invoice counts: another order's sale, a declined one, or a phone payment are not taken", async () => {
    const id = await order("PENDING_PAYMENT");
    const other = await order("PENDING_PAYMENT");
    h.rows = [sale(other, "232.47", "500001"), { ...sale(id, "232.47", "500002"), xResponseResult: "Declined" }, { ...sale(id, "232.47", "500003"), xInvoice: "8455551234" }];
    expect((await confirmFromSola(id, { source: "test" })).result).toBe("none");
    expect((await get(id)).paidCents).toBe(0);
  });
});

describe("order 1094: before any hold is released, Sola is checked", () => {
  it("the clock's release: a paid one is recorded instead of released; an unpaid one is released as before", async () => {
    const paid = await order("PENDING_PAYMENT", { holdMs: -60_000 });
    const unpaid = await order("PENDING_PAYMENT", { holdMs: -60_000 });
    h.rows = [sale(paid, "232.47", "11228112600")];
    await releaseExpired();
    expect(h.calls).toBe(1); // one report read for the whole run
    expect((await get(paid)).status).toBe("CONFIRMED");
    expect((await get(paid)).paidCents).toBe(23247);
    expect((await get(unpaid)).status).toBe("CANCELLED");
  });
  it("Sola does not answer: the hold is kept for the next run (never released blind)", async () => {
    const id = await order("PENDING_PAYMENT", { holdMs: -60_000 });
    h.fail = true;
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await releaseExpired();
    err.mockRestore();
    expect((await get(id)).status).toBe("PENDING_PAYMENT");
    h.fail = false;
    await releaseExpired();
    expect((await get(id)).status).toBe("CANCELLED");
  });
  it("without SOLA_API_KEY nothing can be checked: released as before", async () => {
    delete process.env.SOLA_API_KEY;
    const id = await order("PENDING_PAYMENT", { holdMs: -60_000 });
    await releaseExpired();
    expect(h.calls).toBe(0);
    expect((await get(id)).status).toBe("CANCELLED");
  });
  it("a staff hold with a card page out: recorded instead of Hold expired", async () => {
    const id = await order("PENDING_PAYMENT", { holdMs: -60_000, staffHold: true });
    const none = await order("ON_HOLD", { holdMs: -60_000, staffHold: true });
    h.rows = [sale(id, "232.47", "11228112700")];
    await expireStaffHolds();
    expect((await get(id)).status).toBe("CONFIRMED");
    expect((await get(none)).status).toBe("HOLD_EXPIRED");
  });
});

describe("order 1094: covers Charge card now", () => {
  it("a partial card charge on a confirmed order: found in Sola's report, recorded once, the rest stays due", async () => {
    const id = await order("CONFIRMED");
    const r = await chargeCardNowAction(id, "100.00", { choice: "delivery" });
    expect(r.ok).toBe(true);
    h.rows = [sale(id, "100.00", "11228112800")];
    expect((await confirmFromSola(id, { source: "test" })).result).toBe("recorded");
    expect((await confirmFromSola(id, { source: "test" })).result).toBe("none");
    const o = await get(id);
    expect([o.paidCents, o.status]).toEqual([10000, "CONFIRMED"]);
    expect((o.totalCents ?? 0) - o.paidCents).toBe(13247);
  });
  it("Charge card now on a waiting order whose hold then ends: recorded, not released", async () => {
    const id = await order("PENDING_PAYMENT");
    expect((await chargeCardNowAction(id, "232.47", { choice: "delivery" })).ok).toBe(true);
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, id));
    h.rows = [sale(id, "232.47", "11228112900")];
    await releaseExpired();
    expect((await get(id)).status).toBe("CONFIRMED");
  });
});

describe("order 1094: the customer back from the card page", () => {
  it("the /paid page checks Sola and records the sale (never from the URL alone)", async () => {
    const id = await order("PENDING_PAYMENT");
    const { default: Paid } = await import("@/app/paid/page");
    // the URL claims approved, but Sola's report has nothing: nothing recorded
    await Paid({ searchParams: Promise.resolve({ invoice: invoiceFor(id), xResult: "A", xRefNum: "999" }) });
    expect((await get(id)).paidCents).toBe(0);
    h.rows = [sale(id, "232.47", "11228113000")];
    await Paid({ searchParams: Promise.resolve({ invoice: invoiceFor(id), xResult: "A", xRefNum: "11228113000" }) });
    expect((await get(id)).status).toBe("CONFIRMED");
  });
});

describe("deep check Nov 30 03:00 Z8: a second real Sola sale on a booking already paid through Sola", () => {
  it("is not counted again, and the Owner gets the 'please refund' email once", async () => {
    const id = await order("CONFIRMED", { paid: 23247 });
    await db.update(schema.orders).set({ solaRefNum: "z8-first" }).where(eq(schema.orders.id, id));
    h.rows = [sale(id, "232.47", "z8-first"), sale(id, "232.47", "z8-second")];
    const r = await confirmFromSola(id, { source: "sweep" } as never);
    expect(r.result).toBe("already_paid");
    expect((await get(id)).paidCents).toBe(23247);
    expect(h.emails.filter((s) => s.includes("second payment on order"))).toHaveLength(1);
    await confirmFromSola(id, { source: "sweep" } as never);
    expect(h.emails.filter((s) => s.includes("second payment on order"))).toHaveLength(1);
  });
  it("a booking recorded by hand (no Sola reference, the order 1094 case) gets no refund email", async () => {
    const id = await order("CONFIRMED", { paid: 23247 });
    h.rows = [sale(id, "232.47", "z8-hand")];
    await confirmFromSola(id, { source: "sweep" } as never);
    expect(h.emails.filter((s) => s.includes("second payment on order"))).toHaveLength(0);
  });
});


describe("deep check Nov 30 11:58 B29: two checks at the same moment", () => {
  it("the sweep and /paid at once: the 'please refund' email goes once", async () => {
    const id = await order("CONFIRMED", { paid: 23247 });
    await db.update(schema.orders).set({ solaRefNum: "b29-first" }).where(eq(schema.orders.id, id));
    h.rows = [sale(id, "232.47", "b29-first"), sale(id, "232.47", "b29-second")];
    const before = h.emails.filter((s) => s.includes("second payment on order")).length;
    await Promise.all([confirmFromSola(id, { source: "sweep" } as never), confirmFromSola(id, { source: "paid page" } as never), confirmFromSola(id, { source: "order page" } as never)]);
    expect(h.emails.filter((s) => s.includes("second payment on order")).length - before).toBe(1);
  });
});
