import { beforeAll, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
const h = vi.hoisted(() => ({ emails: [] as string[], texts: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async (_t: string, b: string) => (h.texts.push(b), { sent: true }), sendEmail: async (_to: string, s: string) => (h.emails.push(s), { sent: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/clock", async (orig) => ({ ...(await orig<typeof import("@/lib/clock")>()), calendarNow: () => new Date("2026-12-01T17:00:00Z") }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { invoiceFor } from "@/lib/sola";
import { POST as solaWebhook } from "@/app/api/sola/webhook/route";
const PIN = "test-pin";
const sign = (f: Record<string, string>) => crypto.createHash("md5").update(Object.entries(f).map(([k, v]) => [k.toLowerCase(), v] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, v]) => v).join("") + PIN).digest("hex");
const post = (f: Record<string, string>) => solaWebhook(new Request("https://hupup.example/api/sola/webhook", { method: "POST", body: new URLSearchParams(f).toString(), headers: { "ck-signature": sign(f) } }));

beforeAll(() => {
  process.env.AUTH_SECRET = "test-secret";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_WEBHOOK_PIN = PIN;
  process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
  process.env.ADMIN_EMAIL = "owner@example.com";
  delete process.env.SOLA_API_KEY;
});

/* Deep check Nov 30 15:00 C4: an old card-page amount paid after the order got cheaper was confirmed silently (the extra booked as a tip, no Owner email). */
describe("C4: old card page amount paid after the order got cheaper", () => {
  it("is confirmed, noted on the order, and the Owner is emailed to check and refund", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "C", sortOrder: 1 }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 1 }).returning();
    const [cu] = await db.insert(schema.customers).values({ name: "A B", phone: "+18455550002" }).returning();
    // the card page was opened for 2 castles ($232.47 with delivery and tax); staff then took one off: $123.85 now
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", customerId: cu.id, eventDate: "2027-08-10", pickupDate: "2027-08-11", deliveryAddress: "12 Forest Road, Monroe", subtotalCents: 10000, deliveryZone: "area", deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: 885, totalCents: 12385, paidCents: 0, holdExpiresAt: new Date(Date.now() + 600_000), linkHoldKind: "admin" } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 10000 });
    const r = await post({ xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: invoiceFor(o.id), xAuthAmount: "232.47", xRefNum: "777001" });
    await r.text();
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    const books = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, o.id));
    expect(after.status).toBe("CONFIRMED");
    expect(after.paidCents).toBe(23247);
    expect(h.emails.some((s) => /too much/i.test(s))).toBe(true);
    expect(after.notes ?? "").toMatch(/more than the total/);
    expect(books.length).toBeGreaterThan(0);
  });
});
