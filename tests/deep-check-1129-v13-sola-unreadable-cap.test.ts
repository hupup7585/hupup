import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";

/* Deep check Sun Nov 29, 2026, 2:58 PM, V13 (order 1094 safety net, now live): while Sola's report could not be read
   (wrong key, Sola down), every expired payment-link hold was kept for good, with only a log line, so its items never
   came free. Now a hold is kept at most one hour past its end, then released as before, and the Owner is emailed once
   a day while it lasts. */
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

describe("V13 Sola's report cannot be read", () => {
  it("a hold that ended a minute ago is kept; one that ended two hours ago is released; the Owner is emailed once", async () => {
    const recent = await order("PENDING_PAYMENT", { holdMs: -60_000 });
    const old = await order("PENDING_PAYMENT", { holdMs: -2 * 3600_000 });
    h.fail = true;
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await releaseExpired();
    await releaseExpired();
    err.mockRestore();
    expect((await get(recent)).status).toBe("PENDING_PAYMENT");
    expect((await get(old)).status).toBe("CANCELLED");
    expect(h.emails.filter((e) => e.includes("Sola's report could not be read"))).toHaveLength(1);
  });
  it("a staff hold that ended two hours ago with Sola down: Hold expired as before", async () => {
    const id = await order("PENDING_PAYMENT", { holdMs: -2 * 3600_000, staffHold: true });
    h.fail = true;
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expireStaffHolds();
    err.mockRestore();
    expect((await get(id)).status).toBe("HOLD_EXPIRED");
  });
});
