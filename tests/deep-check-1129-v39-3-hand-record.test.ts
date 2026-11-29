import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";

/* Deep check Nov 29, 2026, 14:58, V39-3 (order 1094 safety net, live since 4:10 PM): a $100 deposit taken in Sola and
   recorded by hand before U5 has no Sola reference; the safety net took the same $100 sale as new and added it again
   (paid $200). Now it is noted for the Owner and not counted again; a second, different sale still counts. */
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
import { markPaid, releaseExpired } from "@/lib/orders";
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

describe("V39-3 a hand-recorded Sola payment with no reference", () => {
  it("the same $100 in Sola: not counted again, the Owner is told; another $132.47 sale is recorded", async () => {
    const id = await order("PENDING_PAYMENT", { holdMs: 600_000 });
    await markPaid(id, 10000, "sola");
    await db.insert(schema.auditLog).values({ action: "order.payment_recorded", entityType: "order", entityId: String(id), after: { cents: 10000, method: "sola" } });
    h.rows = [sale(id, "100.00", "DEP100")];
    const r = await confirmFromSola(id, { source: "test" });
    expect(r.result).toBe("none");
    expect((await get(id)).paidCents).toBe(10000);
    expect(h.emails.some((e) => e.includes("may already be recorded by hand"))).toBe(true);
    // checking again: still not counted, no second email
    h.emails.length = 0;
    await confirmFromSola(id, { source: "test" });
    expect((await get(id)).paidCents).toBe(10000);
    // the balance paid by a real second sale is recorded as before
    h.rows = [sale(id, "100.00", "DEP100"), sale(id, "132.47", "BAL132")];
    await confirmFromSola(id, { source: "test" });
    expect((await get(id)).paidCents).toBe(23247);
  });
});
