import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";

/* Abraham, Nov 29, 2026, 7:12 PM (urgent): "When I finish an order ... It is paid. It always says by orders that it is
   waiting payment." (orders 1094, 1097: Sola approved the card, Admin never showed Paid.) Now: Sola's notice marks it
   paid (and every hit is logged); without the notice, the sweep reads Sola's report (Orders list, Dashboard, the hourly
   job, the card page) and records it as Card (Sola) with its reference, never twice. Sales before 7:15 PM and orders
   1094 / 1097 are only listed in System status (Hark checks them with Abraham), never recorded by the sweep. */
const h = vi.hoisted(() => ({ rows: [] as Record<string, string>[], reads: 0, emails: [] as string[] }));
vi.mock("@/lib/clock", async (orig) => ({ ...(await orig<typeof import("@/lib/clock")>()), calendarNow: () => new Date("2026-12-01T17:00:00Z") /* a Tuesday noon ET */ }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { db, schema } from "@/lib/db";
import { invoiceFor } from "@/lib/sola";
import { AUTO_FROM, sweepSolaSales, unrecordedSolaSales } from "@/lib/sola-sweep";
import { cardPaymentStatusAction } from "@/app/admin/(app)/orders/actions";
import { POST as solaWebhook } from "@/app/api/sola/webhook/route";

const PIN = "test-pin";
const NOW = new Date("2026-11-30T02:00:00Z"); // Nov 29, 9 PM ET
const sign = (f: Record<string, string>) => crypto.createHash("md5").update(Object.entries(f).map(([k, v]) => [k.toLowerCase(), v] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, v]) => v).join("") + PIN).digest("hex");
const notice = (id: number, amount: string, ref: string) => {
  const f = { xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: invoiceFor(id), xAuthAmount: amount, xMaskedCardNumber: "4xxxxxxxxxxx1111", xRefNum: ref };
  return solaWebhook(new Request("https://hupupattractions.com/api/sola/webhook", { method: "POST", body: new URLSearchParams(f).toString(), headers: { "content-type": "application/x-www-form-urlencoded", "ck-signature": sign(f) } }));
};
const sale = (id: number, amount: string, ref: string, et = "2026-11-29 20:30:00") => ({ xRefNum: ref, xAmount: amount, xEnteredDate: et, xInvoice: invoiceFor(id), xMaskedCardNumber: "4xxxxxxxxxxx4242", xResponseResult: "Approved" });
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
async function posCardOrder(id?: number) {
  // New booking with card payment: waiting for payment, its card page out (held 25 minutes)
  const [o] = await db.insert(schema.orders).values({ ...(id ? { id } : {}), status: "PENDING_PAYMENT", channel: "POS", eventDate: "2026-12-06", pickupDate: "2026-12-07", subtotalCents: 23247, totalCents: 23247, holdExpiresAt: new Date(Date.now() + 25 * 60_000) /* from the real clock (the test must pass at any hour) */, linkHoldKind: "admin" } as never).returning();
  return o.id;
}

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupupattractions.com";
  process.env.SOLA_WEBHOOK_PIN = PIN;
  process.env.SOLA_API_KEY = "test-key";
  vi.stubGlobal("fetch", async (url: string) => {
    if (!String(url).includes("cardknox.com/reportjson")) throw new Error(`unexpected fetch ${url}`);
    h.reads++;
    return new Response(JSON.stringify({ xResult: "S", xReportData: h.rows }), { headers: { "Content-Type": "application/json" } });
  });
});
beforeEach(() => {
  h.rows = [];
  h.reads = 0;
});

describe("Abraham, 7:12 PM: a card sale Sola approved always shows Paid", () => {
  it("Sola's notice arrives: the New booking card order is Paid (Card (Sola), its reference)", async () => {
    const id = await posCardOrder();
    expect((await notice(id, "232.47", "11229000001")).status).toBe(200);
    const o = await get(id);
    expect([o.status, o.paidCents, o.paymentMethod, o.solaRefNum]).toEqual(["CONFIRMED", 23247, "sola", "11229000001"]);
  });

  it("Sola's notice never comes: the sweep finds the sale in Sola's report and the order is Paid", async () => {
    const id = await posCardOrder();
    h.rows = [sale(id, "232.47", "11229000002")];
    const r = await sweepSolaSales("test", { now: NOW });
    expect(r.recorded).toEqual([id]);
    expect(h.reads).toBe(1); // one read for every order
    const o = await get(id);
    expect([o.status, o.paidCents, o.solaRefNum]).toEqual(["CONFIRMED", 23247, "11229000002"]);
  });

  it("the same sale from every side (two notices, the sweep twice, the card page): recorded once", async () => {
    const id = await posCardOrder();
    h.rows = [sale(id, "232.47", "11229000003")];
    await notice(id, "232.47", "11229000003");
    await notice(id, "232.47", "11229000003");
    await sweepSolaSales("test", { now: NOW });
    await sweepSolaSales("test", { now: NOW });
    await cardPaymentStatusAction(id);
    expect((await get(id)).paidCents).toBe(23247);
    const books = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id));
    expect(books.filter((b) => b.kind === "income").reduce((t, b) => t + b.amountCents, 0)).toBe(23247);
  });

  it("the card page (open in New booking) shows Paid as soon as Sola approves", async () => {
    const id = await posCardOrder();
    expect((await cardPaymentStatusAction(id)).paidCents).toBe(0);
    h.rows = [sale(id, "232.47", "11229000004")];
    const r = await cardPaymentStatusAction(id);
    expect([r.paid, r.paidCents, r.dueCents, r.status]).toEqual([true, 23247, 0, "CONFIRMED"]);
  });

  it("older sales (before 7:15 PM) and orders 1094 / 1097 are listed for Hark, never recorded by the sweep", async () => {
    const old = await posCardOrder();
    const o94 = await posCardOrder(94);
    const o97 = await posCardOrder(97);
    expect(AUTO_FROM.toISOString()).toBe("2026-11-30T00:15:00.000Z");
    h.rows = [sale(old, "232.47", "11228000100", "2026-11-29 14:19:41"), sale(o94, "232.47", "11228112506", "2026-11-29 14:19:41"), sale(o97, "232.47", "11229000097", "2026-11-29 19:30:00")];
    const r = await sweepSolaSales("test", { now: NOW });
    expect(r.recorded).toEqual([]);
    for (const id of [old, o94, o97]) expect((await get(id)).paidCents).toBe(0);
    const list = await unrecordedSolaSales({ now: NOW });
    expect(list.map((u) => [u.orderNumber, u.refNum, u.cents, u.handRecorded, u.auto])).toEqual([
      [String(1000 + old), "11228000100", 23247, false, false],
      ["1094", "11228112506", 23247, true, false],
      ["1097", "11229000097", 23247, true, false],
    ]);
    // System status shows the list on request
    const { default: StatusPage } = await import("@/app/admin/(app)/status/page");
    const html = renderToStaticMarkup(await StatusPage({ searchParams: Promise.resolve({ sola: "1" }) }));
    expect(html).toContain("Sola Sales Not on Their Order");
    expect(html).toContain("11228112506");
    expect(html).toContain("Being recorded by hand (Hark)");
    expect(html).toContain("Check with Abraham, then record it");
  });

  it("a hand record with the Sola reference (as Hark does for 1094 / 1097) takes the sale off the list", async () => {
    const id = await posCardOrder();
    h.rows = [sale(id, "232.47", "11228000200", "2026-11-29 15:00:00")];
    const { recordPaymentAction } = await import("@/app/admin/(app)/orders/actions");
    expect((await recordPaymentAction(id, "232.47", "sola", "11228000200")).ok).toBe(true);
    expect((await unrecordedSolaSales({ now: NOW })).some((u) => u.refNum === "11228000200")).toBe(false);
  });
});

describe("Hark, 7:21 PM (order 1096): a partial card payment staff chose is recorded by itself", () => {
  it("staff hold with delivery and tax ($232.47), Charge card now $200 on purpose: recorded, Awaiting payment, $32.47 due, no underpaid email; the rest confirms it", async () => {
    process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
    const [o] = await db
      .insert(schema.orders)
      .values({ status: "ON_HOLD", channel: "POS", eventDate: "2026-12-08", pickupDate: "2026-12-09", deliveryAddress: "12 Forest Road, Monroe", subtotalCents: 20000, deliveryZone: "area", deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: 1747, totalCents: 23247, holdExpiresAt: new Date(Date.now() + 2 * 86_400_000), linkHoldKind: "staff_hold" } as never)
      .returning();
    const { chargeCardNowAction } = await import("@/app/admin/(app)/orders/actions");
    const r = await chargeCardNowAction(o.id, "200.00", { choice: "delivery" });
    expect(r.ok).toBe(true);
    expect(new URL(r.cardUrl!).searchParams.get("xAmount")).toBe("200.00"); // the amount staff chose
    expect((await get(o.id)).status).toBe("PENDING_PAYMENT"); // "Card charged by staff from a staff hold"
    // Sola approves $200; its notice never comes; the sweep (or the card page) records it
    h.emails.length = 0;
    h.rows = [sale(o.id, "200.00", "11229462982", "2026-11-29 20:40:00")];
    expect((await sweepSolaSales("test", { now: NOW })).recorded).toEqual([o.id]);
    const after = await get(o.id);
    expect([after.paidCents, after.status, after.paymentMethod, after.solaRefNum]).toEqual([20000, "PENDING_PAYMENT", "sola", "11229462982"]);
    expect((after.totalCents ?? 0) - after.paidCents).toBe(3247);
    expect(after.notes ?? "").toContain("$32.47 still due");
    expect(h.emails.some((s) => /less than|underpaid|short/i.test(s))).toBe(false);
    // the rest by card: paid in full, confirmed
    const rest = await chargeCardNowAction(o.id, "32.47", { choice: "delivery" });
    expect(rest.ok).toBe(true);
    h.rows = [...h.rows, sale(o.id, "32.47", "11229462999", "2026-11-29 20:50:00")];
    await sweepSolaSales("test", { now: NOW });
    const done = await get(o.id);
    expect([done.paidCents, done.status]).toEqual([23247, "CONFIRMED"]);
  });

  it("a payment link paid short by the customer (not a staff partial) still goes to Needs attention, as before", async () => {
    const id = await posCardOrder();
    h.rows = [sale(id, "100.00", "11229000555")];
    await sweepSolaSales("test", { now: NOW });
    const o = await get(id);
    expect([o.paidCents, o.status]).toEqual([10000, "NEEDS_ATTENTION"]);
  });
});

describe("ecstatic-bell V43: a partly paid order keeps its unit (no double booking)", () => {
  it("after a staff partial, Charge card now for the rest sets no hold end; even an ended hold still holds the unit", async () => {
    process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
    const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons V43", sortOrder: 1, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle V43", priceCents: 20000, quantity: 1, active: true }).returning();
    const [o] = await db
      .insert(schema.orders)
      .values({ status: "ON_HOLD", channel: "POS", eventDate: "2026-12-15", pickupDate: "2026-12-16", deliveryAddress: "12 Forest Road, Monroe", subtotalCents: 20000, deliveryZone: "area", deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: 1747, totalCents: 23247, holdExpiresAt: new Date(Date.now() + 2 * 86_400_000), linkHoldKind: "staff_hold" } as never)
      .returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
    const { chargeCardNowAction } = await import("@/app/admin/(app)/orders/actions");
    const { checkBookable } = await import("@/lib/availability");
    expect((await chargeCardNowAction(o.id, "200.00", { choice: "delivery" })).ok).toBe(true);
    h.rows = [sale(o.id, "200.00", "11229430001", "2026-11-29 20:40:00")];
    await sweepSolaSales("test", { now: NOW });
    expect([(await get(o.id)).status, (await get(o.id)).paidCents]).toEqual(["PENDING_PAYMENT", 20000]);
    // the rest by card: no time limit on a booking that is partly paid
    expect((await chargeCardNowAction(o.id, "32.47", { choice: "delivery" })).ok).toBe(true);
    expect((await get(o.id)).holdExpiresAt).toBeNull();
    expect(await checkBookable(p.id, 1, "2026-12-15")).toBe(0); // the unit is still taken
    // and if an end time were in the past anyway (an older order), money on it keeps the unit held
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60 * 60_000) }).where(eq(schema.orders.id, o.id));
    expect(await checkBookable(p.id, 1, "2026-12-15")).toBe(0);
    // the clock's release never cancels it (money on it)
    const { releaseExpired } = await import("@/lib/orders");
    await releaseExpired();
    expect((await get(o.id)).status).toBe("PENDING_PAYMENT");
  });
});

describe("V44: the System status list shows only real sales", () => {
  it("a voided sale or a refund of one of our invoices is never listed as money received", async () => {
    const id = await posCardOrder();
    h.rows = [
      { ...sale(id, "232.47", "11228000301", "2026-11-29 15:00:00"), xVoid: "1" },
      { ...sale(id, "232.47", "11228000302", "2026-11-29 15:05:00"), xCommand: "cc:refund" },
      sale(id, "232.47", "11228000303", "2026-11-29 15:10:00"),
    ];
    const refs = (await unrecordedSolaSales({ now: NOW })).filter((u) => u.orderId === id).map((u) => u.refNum);
    expect(refs).toEqual(["11228000303"]);
  });
});

describe("PA-14: Sola sales from before Nov 29, 7:15 PM (Admin choice, default: listed only)", () => {
  it("auto: the sweep records old sales too, never the hand-recorded orders, never twice", async () => {
    const { saveSetting, SETTING_DEFAULTS } = await import("@/lib/settings");
    expect((SETTING_DEFAULTS as Record<string, unknown>).oldSolaSalesMode).toBe("list");
    const old = await posCardOrder();
    const o100 = await posCardOrder(100);
    h.rows = [sale(old, "232.47", "PA14AUTO1", "2026-11-29 14:19:41"), sale(o100, "232.47", "PA14AUTO100", "2026-11-29 14:19:41")];
    expect((await sweepSolaSales("test", { now: NOW })).recorded).toEqual([]); // list (default): nothing recorded
    await saveSetting("oldSolaSalesMode" as never, "auto" as never);
    expect((await sweepSolaSales("test", { now: NOW })).recorded).toEqual([old]);
    expect((await sweepSolaSales("test", { now: NOW })).recorded).toEqual([]); // never twice
    expect([(await get(old)).paidCents, (await get(old)).solaRefNum, (await get(o100)).paidCents]).toEqual([23247, "PA14AUTO1", 0]);
    await saveSetting("oldSolaSalesMode" as never, "list" as never);
  });

  it("button: the Owner records one listed sale; refused when off, on a hand-recorded order, or a second time", async () => {
    const { saveSetting } = await import("@/lib/settings");
    const { recordOldSolaSale } = await import("@/lib/sola-sweep");
    const old = await posCardOrder();
    const o101 = await posCardOrder(101);
    h.rows = [sale(old, "232.47", "PA14BTN1", "2026-11-29 14:19:41"), sale(o101, "232.47", "PA14BTN101", "2026-11-29 14:19:41")];
    expect((await recordOldSolaSale(old, "PA14BTN1", null, { now: NOW })).ok).toBe(false); // list (default): no button
    await saveSetting("oldSolaSalesMode" as never, "button" as never);
    expect((await sweepSolaSales("test", { now: NOW })).recorded).toEqual([]); // the sweep still leaves them
    const { default: StatusPage } = await import("@/app/admin/(app)/status/page");
    const html = renderToStaticMarkup(await StatusPage({ searchParams: Promise.resolve({ sola: "1" }) }));
    expect(html).toContain(`Record on Order ${1000 + old}`);
    expect(html.match(/Record on Order \d+/g)).toEqual([`Record on Order ${1000 + old}`]); // never 1101 (by hand)
    expect((await recordOldSolaSale(o101, "PA14BTN101", null, { now: NOW })).ok).toBe(false);
    const r = await recordOldSolaSale(old, "PA14BTN1", null, { now: NOW });
    expect(r).toEqual({ ok: true, message: `Recorded on Order Number ${1000 + old}.` });
    expect((await get(old)).paidCents).toBe(23247);
    expect((await recordOldSolaSale(old, "PA14BTN1", null, { now: NOW })).ok).toBe(false); // never twice
    expect((await get(old)).paidCents).toBe(23247);
    await saveSetting("oldSolaSalesMode" as never, "list" as never);
  });
});
