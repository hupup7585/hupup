import { beforeAll, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";

/* Deep check Nov 29, 2026, 14:58, V39-1 (live since the 4:10 PM merge): "Charge card now" on one day of a booking for
   several days charges that day's own balance with that day's invoice, but Sola's approval was booked by the group
   rules: to the group's first day (a paid day showed overpaid, "refund it") or to a day still waiting for its link
   (confirmed with another day's money; its link could then be paid again). Now the money goes on the day charged. */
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
import { chargeCardNowAction } from "@/app/admin/(app)/orders/actions";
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

describe("V39-1 Charge card now on one day of a group", () => {
  it("day 1 paid, day 2 confirmed with a balance: charging day 2 pays day 2 (day 1 never overpaid)", async () => {
    const a = await order("CONFIRMED", { paid: 23247 });
    const b = await order("CONFIRMED");
    await db.update(schema.orders).set({ paymentGroupId: a.id }).where(eq(schema.orders.id, a.id));
    await db.update(schema.orders).set({ paymentGroupId: a.id }).where(eq(schema.orders.id, b.id));
    expect((await chargeCardNowAction(b.id, "232.47", { choice: "delivery" })).ok).toBe(true);
    expect((await approved(b.id, "232.47", "V391A")).status).toBe(200);
    expect((await get(a.id)).paidCents).toBe(23247);
    expect((await get(b.id)).paidCents).toBe(23247);
  });
  it("day 1 waiting for its link, day 2 confirmed: charging day 2 pays day 2; day 1 still waits for its own payment", async () => {
    const a = await order("PENDING_PAYMENT", { holdMs: 600_000 });
    const b = await order("CONFIRMED");
    await db.update(schema.orders).set({ paymentGroupId: a.id }).where(eq(schema.orders.id, a.id));
    await db.update(schema.orders).set({ paymentGroupId: a.id }).where(eq(schema.orders.id, b.id));
    expect((await chargeCardNowAction(b.id, "232.47", { choice: "delivery" })).ok).toBe(true);
    await approved(b.id, "232.47", "V391B");
    expect((await get(b.id)).paidCents).toBe(23247);
    const day1 = await get(a.id);
    expect([day1.paidCents, day1.status]).toEqual([0, "PENDING_PAYMENT"]);
  });
});
