import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 27, 9:00 AM, P24: Admin "Send payment link" on an order waiting for payment set a fresh hold even when
   the hold had already run out and someone else had booked an item meanwhile; the customer could then pay and the order
   was confirmed: a double booking. Now an ended hold is held again only when the whole order is still free. */
const h = vi.hoisted(() => ({ texts: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async (_to: string, b: string) => (h.texts.push(b), { sent: true }), sendEmail: async () => ({ sent: true }), sendOrderText: async (x: { body: string }) => (h.texts.push(x.body), { texted: true, emailed: false, message: "ok" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { sendPayLinkAction } from "@/app/admin/(app)/orders/actions";

process.env.AUTH_SECRET = "test-secret";
process.env.PUBLIC_BASE_URL = "https://hupup.example";
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
async function waiting(tag: string, holdEnded: boolean) {
  const [c] = await db.insert(schema.categories).values({ name: `Bounce ${tag}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${tag}`, priceCents: 20000, quantity: 1 }).returning();
  const [cu] = await db.insert(schema.customers).values({ name: "Leah", phone: `+1845555${tag}` }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "PENDING_PAYMENT", channel: "POS", customerId: cu.id, eventDate: "2027-07-13", pickupDate: "2027-07-14", deliveryAddress: "12 Forest Road, Monroe", subtotalCents: 20000, deliveryZone: "area", deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: 1747, totalCents: 23247, holdExpiresAt: new Date(Date.now() + (holdEnded ? -60_000 : 600_000)) })
    .returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  return { o, p };
}

describe("deep check 09:00 P24: Admin Send payment link after the hold ran out", () => {
  it("the castle was booked by someone else meanwhile: no link, the hold is not renewed", async () => {
    const { o, p } = await waiting("2401", true);
    const [other] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-07-13", pickupDate: "2027-07-14" }).returning();
    await db.insert(schema.orderItems).values({ orderId: other.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
    h.texts.length = 0;
    const r = await sendPayLinkAction(o.id);
    expect(r.ok).toBe(false);
    expect(r.message).toContain("booked by someone else");
    expect(h.texts).toEqual([]);
    expect((await get(o.id)).holdExpiresAt!.getTime()).toBeLessThan(Date.now());
  });
  it("the hold ran out but the castle is still free: held again and the link goes out", async () => {
    const { o } = await waiting("2402", true);
    h.texts.length = 0;
    const r = await sendPayLinkAction(o.id);
    expect(r.ok).toBe(true);
    expect(h.texts.length).toBe(1);
    expect((await get(o.id)).holdExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 20 * 60_000);
  });
  it("the hold is still on: the link goes out as before", async () => {
    const { o } = await waiting("2403", false);
    expect((await sendPayLinkAction(o.id)).ok).toBe(true);
  });
});
