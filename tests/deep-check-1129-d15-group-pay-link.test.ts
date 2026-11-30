import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29 08:58 D15: Admin "Send payment link" on a booking over two days (one payment group). The page charges
   both days; before the fix the text gave day 1's amount only and renewed only day 1's hold, so day 2's ended hold made
   the link show "expired". */
const h = vi.hoisted(() => ({ texts: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/order-pricing", async (orig) => ({ ...(await orig<typeof import("@/lib/order-pricing")>()), ensurePriced: async () => true }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async (_to: string, b: string) => (h.texts.push(b), { sent: true }), sendEmail: async () => ({ sent: true }), sendOrderText: async (x: { body: string }) => (h.texts.push(x.body), { texted: true, emailed: false, message: "ok" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { sendPayLinkAction } from "@/app/admin/(app)/orders/actions";

process.env.AUTH_SECRET = "test-secret";
process.env.PUBLIC_BASE_URL = "https://hupup.example";
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

describe("D15: payment link for a two-day booking", () => {
  it("the text gives both days' amount and day 2's ended hold is renewed (it was free)", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Bounce G", sortOrder: 1 }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle G", priceCents: 10000, quantity: 1 }).returning();
    const [cu] = await db.insert(schema.customers).values({ name: "Leah", phone: "+18455552501" }).returning();
    const base = { status: "PENDING_PAYMENT" as const, channel: "POS" as const, customerId: cu.id, subtotalCents: 10000, deliveryFeeCents: 0, taxCents: 0, totalCents: 10000 };
    const [d1] = await db.insert(schema.orders).values({ ...base, eventDate: "2027-07-13", pickupDate: "2027-07-14", holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
    const [d2] = await db.insert(schema.orders).values({ ...base, eventDate: "2027-07-20", pickupDate: "2027-07-21", holdExpiresAt: new Date(Date.now() - 60_000), paymentGroupId: d1.id }).returning();
    await db.update(schema.orders).set({ paymentGroupId: d1.id }).where(eq(schema.orders.id, d1.id));
    await db.insert(schema.orderItems).values([{ orderId: d1.id, productId: p.id, qty: 1, unitPriceCents: 10000 }, { orderId: d2.id, productId: p.id, qty: 1, unitPriceCents: 10000 }]);
    const r = await sendPayLinkAction(d1.id);
    expect(r.ok).toBe(true);
    expect(h.texts[0]).toContain("$200.00 due"); // before the fix: $100.00
    expect((await get(d2.id)).holdExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 20 * 60_000); // before: still ended
  });
});
