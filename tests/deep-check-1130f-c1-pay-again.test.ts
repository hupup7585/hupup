import { beforeAll, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ rows: [] as Record<string, string>[], texts: [] as string[], redirects: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async (_t: string, b: string) => (h.texts.push(b), { sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/clock", async (orig) => ({ ...(await orig<typeof import("@/lib/clock")>()), calendarNow: () => new Date("2026-12-01T17:00:00Z") }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { h.redirects.push(u); throw new Error("REDIRECT " + u); }, notFound: () => { throw new Error("NOTFOUND"); } }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { invoiceFor } from "@/lib/sola";
import { payToken } from "@/lib/rental-terms";

beforeAll(() => {
  process.env.AUTH_SECRET = "test-secret";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_WEBHOOK_PIN = "pin";
  process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
  process.env.SOLA_API_KEY = "k";
  process.env.VERCEL_ENV = "production"; // live: Terms draft -> straight to Sola
  vi.stubGlobal("fetch", async (url: string) => {
    if (!String(url).includes("reportjson")) throw new Error(`unexpected fetch ${url}`);
    return new Response(JSON.stringify({ xResult: "S", xReportData: h.rows }), { headers: { "Content-Type": "application/json" } });
  });
});

/*
 * Deep check Nov 30 15:00 C1: the pay link opened again (or "Agree and Pay" pressed) after an approved Sola sale whose
 * notice never reached the site (orders 1094-1098) sent the customer to pay the whole amount a second time.
 */
async function waitingOrder(ref: string) {
  const [c] = await db.insert(schema.categories).values({ name: "C" + ref, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle " + ref, priceCents: 20000, quantity: 1 }).returning();
  const [cu] = await db.insert(schema.customers).values({ name: "A B", phone: "+1845555" + ref.slice(-4) }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", customerId: cu.id, eventDate: "2027-08-10", pickupDate: "2027-08-11", deliveryAddress: "12 Forest Road, Monroe", subtotalCents: 20000, deliveryZone: "area", deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: 1747, totalCents: 23247, paidCents: 0, holdExpiresAt: new Date(Date.now() + 600_000), linkHoldKind: "admin" } as never).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  h.rows.push({ xRefNum: ref, xAmount: "232.47", xEnteredDate: "2026-12-01 11:58:00", xInvoice: invoiceFor(o.id), xMaskedCardNumber: "4xxxxxxxxxxx1111", xCardType: "Visa", xResponseResult: "Approved", xCommand: "cc:sale" });
  return o;
}

describe("C1: a Sola sale whose notice never arrived counts before the customer is sent to pay", () => {
  it("the pay page records the sale and never redirects to the card page", async () => {
    const o = await waitingOrder("999001");
    h.redirects.length = 0;
    const { default: PayPage } = await import("@/app/pay/[orderId]/page");
    await PayPage({ params: Promise.resolve({ orderId: String(1000 + o.id) }), searchParams: Promise.resolve({ t: payToken(o.id) }) }).catch((e) => e);
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(h.redirects.some((u) => u.includes("cardknox.com"))).toBe(false);
    expect(after.paidCents).toBe(23247);
  });
  it("Agree and Pay records the sale and takes nothing more", async () => {
    const o = await waitingOrder("999002");
    h.redirects.length = 0;
    const { agreeAndPayAction } = await import("@/app/pay/[orderId]/actions");
    const r = await agreeAndPayAction(o.id, payToken(o.id), true).catch((e) => e);
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(h.redirects.some((u) => u.includes("cardknox.com"))).toBe(false);
    expect(after.paidCents).toBe(23247);
    expect(r && typeof r === "object" && "error" in r).toBe(true);
  });
});
