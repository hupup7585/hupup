import { beforeAll, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";

/* Main session's next item for the Admin session (Nov 29, 2026, after V39-1): a whole check of Charge card now on a
   booking for several days. The money goes on the day charged; when Sola's notice never comes, the order 1094 safety
   net (Sola's own report) records it on that day, once; a hand record of the same charge (with its Sola reference) adds
   nothing; an older hand record without a reference is never doubled; a partial charge leaves the rest due on that day.
   Builds on deep-check-1129-v39-1-charge-card-group (its helpers). */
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

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { hmac } from "@/lib/auth";
import { invoiceFor } from "@/lib/sola";
import { chargeCardNowAction, recordPaymentAction } from "@/app/admin/(app)/orders/actions";
import { confirmFromSola } from "@/lib/sola-confirm";
import { releaseExpired } from "@/lib/orders";
import { POST as solaWebhook } from "@/app/api/sola/webhook/route";

const PIN = "test-pin";
const sign = (f: Record<string, string>) => crypto.createHash("md5").update(Object.entries(f).map(([k, v]) => [k.toLowerCase(), v] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, v]) => v).join("") + PIN).digest("hex");
const post = (f: Record<string, string>) => solaWebhook(new Request("https://hupup.example/api/sola/webhook", { method: "POST", body: new URLSearchParams(f).toString(), headers: { "ck-signature": sign(f) } }));
const approved = (id: number, amount: string, ref: string) => post({ xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: invoiceFor(id), xAuthAmount: amount, xMaskedCardNumber: "4xxxxxxxxxxx1111", xRefNum: ref });
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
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

const report = (rows: Record<string, string>[]) =>
  vi.stubGlobal("fetch", async (url: string) => {
    if (!String(url).includes("cardknox.com/reportjson")) throw new Error(`unexpected fetch ${url}`);
    return new Response(JSON.stringify({ xResult: "S", xReportData: rows }), { headers: { "Content-Type": "application/json" } });
  });
const sale = (id: number, amount: string, ref: string) => ({ xRefNum: ref, xAmount: amount, xEnteredDate: "2026-11-29 18:20:00", xInvoice: invoiceFor(id), xMaskedCardNumber: "4xxxxxxxxxxx4242", xResponseResult: "Approved" });
const income = async (id: number) => (await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id))).filter((b) => b.kind === "income").reduce((t, b) => t + b.amountCents, 0);
async function group(day1: { status: string; paid?: number; holdMs?: number | null }, day2: { status: string; paid?: number; holdMs?: number | null }) {
  const a = await order(day1.status, day1);
  const b = await order(day2.status, day2);
  await db.update(schema.orders).set({ paymentGroupId: a.id }).where(eq(schema.orders.id, a.id));
  await db.update(schema.orders).set({ paymentGroupId: a.id }).where(eq(schema.orders.id, b.id));
  return { a: a.id, b: b.id };
}

describe("Charge card now on a booking for several days (after V39-1)", () => {
  it("Sola's notice never comes: the safety net books the sale on the day charged, once; day 1 untouched", async () => {
    process.env.SOLA_API_KEY = "test-key";
    const { a, b } = await group({ status: "CONFIRMED", paid: 23247 }, { status: "CONFIRMED" });
    expect((await chargeCardNowAction(b, "232.47", { choice: "delivery" })).ok).toBe(true);
    report([sale(b, "232.47", "MD1")]);
    expect((await confirmFromSola(b, { source: "test" })).result).toBe("recorded");
    expect((await confirmFromSola(b, { source: "test" })).result).toBe("none");
    expect((await confirmFromSola(a, { source: "test" })).result).toBe("none"); // the same sale from the other day's side
    const [d1, d2] = [await get(a), await get(b)];
    expect([d1.paidCents, d2.paidCents, d2.paymentMethod, d2.solaRefNum]).toEqual([23247, 23247, "sola", "MD1"]);
    expect(d1.notes ?? "").not.toMatch(/refund/i);
    expect([await income(a), await income(b)]).toEqual([0, 23247]); // day 1's money came in before the books (seeded)
    // and Sola's notice arriving late after all: the same payment
    expect(await (await approved(b, "232.47", "MD1")).text()).toMatch(/already recorded/);
    expect((await get(b)).paidCents).toBe(23247);
    vi.unstubAllGlobals();
  });

  it("a hand record with the Sola reference, before or after: never counted twice", async () => {
    process.env.SOLA_API_KEY = "test-key";
    // after the notice
    const g1 = await group({ status: "CONFIRMED", paid: 23247 }, { status: "CONFIRMED" });
    await chargeCardNowAction(g1.b, "232.47", { choice: "delivery" });
    await approved(g1.b, "232.47", "4401");
    await recordPaymentAction(g1.b, "232.47", "sola", "4401");
    expect((await get(g1.b)).paidCents).toBe(23247);
    expect(await income(g1.b)).toBe(23247);
    // before the report finds it
    const g2 = await group({ status: "CONFIRMED", paid: 23247 }, { status: "CONFIRMED" });
    await chargeCardNowAction(g2.b, "232.47", { choice: "delivery" });
    expect((await recordPaymentAction(g2.b, "232.47", "sola", "4402")).ok).toBe(true);
    report([sale(g2.b, "232.47", "4402")]);
    expect((await confirmFromSola(g2.b, { source: "test" })).result).toBe("none");
    expect((await get(g2.b)).paidCents).toBe(23247);
    expect((await get(g2.a)).paidCents).toBe(23247);
    vi.unstubAllGlobals();
  });

  it("an older hand record without a reference (as order 1094): the sale is noted, never counted again", async () => {
    process.env.SOLA_API_KEY = "test-key";
    const { a, b } = await group({ status: "CONFIRMED", paid: 23247 }, { status: "CONFIRMED" });
    await chargeCardNowAction(b, "232.47", { choice: "delivery" });
    const { markPaid } = await import("@/lib/orders");
    await markPaid(b, 23247, "sola", null);
    report([sale(b, "232.47", "MD3")]);
    expect((await confirmFromSola(b, { source: "test" })).result).toBe("already_paid");
    expect([(await get(a)).paidCents, (await get(b)).paidCents]).toEqual([23247, 23247]);
    vi.unstubAllGlobals();
  });

  it("a partial charge on day 2: only day 2 gets the money; the rest stays due on day 2", async () => {
    process.env.SOLA_API_KEY = "test-key";
    const { a, b } = await group({ status: "CONFIRMED" }, { status: "CONFIRMED" });
    expect((await chargeCardNowAction(b, "100.00", { choice: "delivery" })).ok).toBe(true);
    report([sale(b, "100.00", "MD4")]);
    expect((await confirmFromSola(b, { source: "test" })).result).toBe("recorded");
    const [d1, d2] = [await get(a), await get(b)];
    expect([d1.paidCents, d1.status, d2.paidCents, d2.status]).toEqual([0, "CONFIRMED", 10000, "CONFIRMED"]);
    expect((d2.totalCents ?? 0) - d2.paidCents).toBe(13247);
    vi.unstubAllGlobals();
  });

  it("day 1 waiting for its link, day 2 charged by card and the notice lost: day 1's hold ends as usual, day 2 is paid", async () => {
    process.env.SOLA_API_KEY = "test-key";
    const { a, b } = await group({ status: "PENDING_PAYMENT", holdMs: -60_000 }, { status: "CONFIRMED" });
    await chargeCardNowAction(b, "232.47", { choice: "delivery" });
    report([sale(b, "232.47", "MD5")]);
    await releaseExpired();
    const [d1, d2] = [await get(a), await get(b)];
    expect(d2.paidCents).toBe(23247); // found on day 2 (the run's one report read)
    expect([d1.paidCents, d1.status]).toEqual([0, "CANCELLED"]); // day 1 had no payment: released as before
    vi.unstubAllGlobals();
    delete process.env.SOLA_API_KEY;
  });
});
