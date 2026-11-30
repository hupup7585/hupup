import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";

/* Order 1098 (Hark for Abraham, Nov 30, 2026): booked in person Mon Nov 30, 11:23 AM ET, $145.97, invoice HU-1098. Sola
   approved the sale by payment link at 11:23:43 (ref 11229320252, card 2801), but Admin still showed "Not paid" and
   the hold would have released the items at 11:48. No Sola notice reached the site, and the sweep reading Sola's own
   report ran only every 3 hours or when the Orders list or Dashboard was opened.
   1) A real-shaped Sola postback for this in-person payment-link order is counted (Paid, its reference, once).
   2) The 5-minute Sola watch (src/lib/sola-watch.ts): approved sales of the last 24 hours are compared with the
      references already handled; a new one is recorded on its order by its Sola reference, never twice, never more
      than Sola shows; nothing new = the database is not touched. */
const h = vi.hoisted(() => ({ rows: [] as Record<string, string>[], calls: 0, emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async (_to: string, s: string) => (h.emails.push(s), { sent: true }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { invoiceFor } from "@/lib/sola";
import { solaWatch, type RefStore } from "@/lib/sola-watch";
import { recordPaymentAction } from "@/app/admin/(app)/orders/actions";
import { POST as solaWebhook } from "@/app/api/sola/webhook/route";

const PIN = "test-pin-1098";
const NOW = new Date("2026-11-30T16:28:00Z"); // 11:28 AM ET, before the hold's 11:48 end
const ENV = { SOLA_API_KEY: "test-key" } as Record<string, string | undefined>;
const sign = (f: Record<string, string>) => crypto.createHash("md5").update(Object.entries(f).map(([k, v]) => [k.toLowerCase(), v] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, v]) => v).join("") + PIN).digest("hex");
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
/** Sola's Report:Approved row for a payment-link sale, as the report returns it. */
const reportRow = (id: number, amount: string, ref: string, at = "2026-11-30 11:23:43") => ({ xRefNum: ref, xAmount: amount, xEnteredDate: at, xInvoice: invoiceFor(id), xMaskedCardNumber: "4xxxxxxxxxxx2801", xCardType: "Visa", xResponseResult: "Approved", xCommand: "cc:sale" });
const memStore = (start: string[] | null = []) => {
  let refs = start;
  const s: RefStore & { refs: () => string[] | null; puts: number } = { puts: 0, refs: () => refs, get: async () => refs, put: async (r) => void ((refs = r), s.puts++) };
  return s;
};
let n = 0;
async function inPersonOrder(id?: number) {
  n++;
  const [c] = await db.insert(schema.categories).values({ name: `Cat 1098-${n}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle 1098-${n}`, priceCents: 12500, quantity: 1 }).returning();
  const [cu] = await db.insert(schema.customers).values({ name: "Mordche G", phone: `+1845555${String(7100 + n)}` }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ ...(id ? { id } : {}), status: "PENDING_PAYMENT", channel: "POS", customerId: cu.id, eventDate: "2026-12-06", pickupDate: "2026-12-07", deliveryAddress: "12 Forest Road, Monroe", subtotalCents: 12500, deliveryZone: "area", deliveryFeeCents: 1000, taxPercent: "8.125", taxCents: 1097, totalCents: 14597, paidCents: 0, createdAt: new Date("2026-11-30T16:20:00Z"), holdExpiresAt: new Date("2026-11-30T16:48:00Z"), linkHoldKind: "admin" } as never)
    .returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 12500 });
  return o.id;
}
const fetcher = (async (url: string) => {
  if (!String(url).includes("cardknox.com/reportjson")) throw new Error(`unexpected fetch ${url}`);
  h.calls++;
  return new Response(JSON.stringify({ xResult: "S", xReportData: h.rows }), { headers: { "Content-Type": "application/json" } });
}) as unknown as typeof fetch;

beforeAll(() => {
  process.env.AUTH_SECRET = "test-secret";
  process.env.PUBLIC_BASE_URL = "https://hupupattractions.com";
  process.env.SOLA_WEBHOOK_PIN = PIN;
  process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
  process.env.ADMIN_EMAIL = "owner@example.com";
  vi.stubGlobal("fetch", fetcher);
});
beforeEach(() => {
  h.rows = [];
  h.calls = 0;
});

describe("order 1098: a real-shaped Sola postback for an in-person payment-link order", () => {
  it("HU-1098, cc:sale, approved, signed: the order is Paid with Sola's reference; the same notice again adds nothing", async () => {
    const id = await inPersonOrder(98);
    expect(invoiceFor(id)).toBe("HU-1098");
    const f = { xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: "HU-1098", xAmount: "145.97", xAuthAmount: "145.97", xMaskedCardNumber: "4xxxxxxxxxxx2801", xCardType: "Visa", xRefNum: "11229320252", xName: "Mordche Gluck", xEnteredDate: "11/30/2026 11:23:43 AM", xToken: "", xAuthCode: "01234Z" };
    const r = await solaWebhook(new Request("https://hupupattractions.com/api/sola/webhook", { method: "POST", body: new URLSearchParams(f).toString(), headers: { "content-type": "application/x-www-form-urlencoded", "ck-signature": sign(f) } }));
    expect(r.status).toBe(200);
    const o = await get(id);
    expect(o.paidCents).toBe(14597);
    expect(o.solaRefNum).toBe("11229320252");
    await solaWebhook(new Request("https://hupupattractions.com/api/sola/webhook", { method: "POST", body: new URLSearchParams(f).toString(), headers: { "content-type": "application/x-www-form-urlencoded", "ck-signature": sign(f) } }));
    expect((await get(id)).paidCents).toBe(14597);
  });
});

describe("order 1098: the 5-minute Sola watch", () => {
  it("no notice ever came: the watch finds the approved sale and records it once (Card (Sola), its reference, Sola's amount)", async () => {
    const id = await inPersonOrder();
    h.rows = [reportRow(id, "145.97", "11229320301")];
    const store = memStore([]);
    const first = await solaWatch({ fetcher, env: ENV, now: NOW, store });
    expect(first.woke).toBe(true);
    expect(first.recorded).toContain(id);
    const o = await get(id);
    expect(o.paidCents).toBe(14597);
    expect(o.solaRefNum).toBe("11229320301");
    expect(store.refs()).toContain("11229320301");
    // 5 minutes later, the same sale: nothing new, the database is not woken, nothing recorded again
    const again = await solaWatch({ fetcher, env: ENV, now: new Date(NOW.getTime() + 300_000), store });
    expect(again.woke).toBe(false);
    expect(again.fresh).toEqual([]);
    expect((await get(id)).paidCents).toBe(14597);
  });

  it("the store is lost (a new reference list): the sweep runs, sees the sale is already on the order, and records nothing twice", async () => {
    const id = await inPersonOrder();
    h.rows = [reportRow(id, "145.97", "11229320302")];
    await solaWatch({ fetcher, env: ENV, now: NOW, store: memStore([]) });
    const r = await solaWatch({ fetcher, env: ENV, now: NOW, store: memStore([]) });
    expect(r.recorded).toEqual([]);
    expect((await get(id)).paidCents).toBe(14597);
  });

  it("as order 1098: recorded by hand with its Sola reference first: the watch never counts it again", async () => {
    const id = await inPersonOrder();
    expect((await recordPaymentAction(id, "145.97", "sola", "11229320303")).ok).toBe(true);
    h.rows = [reportRow(id, "145.97", "11229320303")];
    const r = await solaWatch({ fetcher, env: ENV, now: NOW, store: memStore([]) });
    expect(r.recorded).toEqual([]);
    expect((await get(id)).paidCents).toBe(14597);
  });

  it("never more than Sola shows: a $100 sale on a $145.97 order records $100, the rest stays due", async () => {
    const id = await inPersonOrder();
    h.rows = [reportRow(id, "100.00", "11229320304")];
    await solaWatch({ fetcher, env: ENV, now: NOW, store: memStore([]) });
    expect((await get(id)).paidCents).toBe(10000);
  });

  it("only approved sales of our own invoices: a voided sale, a refund or another company's invoice are not taken", async () => {
    const id = await inPersonOrder();
    h.rows = [
      { ...reportRow(id, "145.97", "11229320305"), xVoid: "1" },
      { ...reportRow(id, "145.97", "11229320306"), xCommand: "cc:refund" },
      { ...reportRow(id, "145.97", "11229320307"), xInvoice: "INV-55" },
    ];
    const r = await solaWatch({ fetcher, env: ENV, now: NOW, store: memStore([]) });
    expect(r.woke).toBe(false);
    expect((await get(id)).paidCents).toBe(0);
  });

  it("no sales in the last 24 hours: Sola is read once, nothing else happens", async () => {
    const store = memStore([]);
    const r = await solaWatch({ fetcher, env: ENV, now: NOW, store });
    expect(h.calls).toBe(1);
    expect(r).toMatchObject({ sales: 0, woke: false });
    expect(store.puts).toBe(0);
  });

  it("without R2 (no reference list): the sweep runs only right after a sale (the last 15 minutes)", async () => {
    const id = await inPersonOrder();
    h.rows = [reportRow(id, "145.97", "11229320308", "2026-11-30 10:00:00")]; // 88 minutes before NOW
    expect((await solaWatch({ fetcher, env: ENV, now: NOW, store: memStore(null) })).woke).toBe(false);
    h.rows = [reportRow(id, "145.97", "11229320308", "2026-11-30 11:23:43")];
    expect((await solaWatch({ fetcher, env: ENV, now: NOW, store: memStore(null) })).recorded).toContain(id);
  });

  it("without SOLA_API_KEY: nothing is read and nothing changes", async () => {
    const r = await solaWatch({ fetcher, env: {}, now: NOW, store: memStore([]) });
    expect(r.error).toMatch(/SOLA_API_KEY/);
    expect(h.calls).toBe(0);
  });

  it("D7 (5:58 PM deep check): an auth-only (money held, not captured) or a capture is never recorded as a card sale", async () => {
    const { isSaleTxn } = await import("@/lib/sola-phonepay");
    expect(isSaleTxn({ command: "cc:authonly", voided: false, amountCents: 14597 })).toBe(false);
    expect(isSaleTxn({ command: "cc:capture", voided: false, amountCents: 14597 })).toBe(false);
    expect(isSaleTxn({ command: "cc:sale", voided: false, amountCents: 14597 })).toBe(true);
    expect(isSaleTxn({ command: "Sale", voided: false, amountCents: 14597 })).toBe(true);
    expect(isSaleTxn({ command: null, voided: false, amountCents: 14597 })).toBe(true); // no kind given: as before
    const id = await inPersonOrder();
    h.rows = [{ ...reportRow(id, "145.97", "11229320399"), xCommand: "cc:authonly" }];
    const r = await solaWatch({ fetcher, env: ENV, now: NOW, store: memStore([]) });
    expect(r.woke).toBe(false);
    expect((await get(id)).paidCents).toBe(0);
  });
});
