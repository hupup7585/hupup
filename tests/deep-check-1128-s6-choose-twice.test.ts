import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }) }));
vi.mock("@/lib/address-checks", async (orig) => ({ ...(await orig<Record<string, unknown>>()), noteAddressCheck: async () => undefined }));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  deliveryQuote: async (address: string | null) => (!address ? { ok: false, reason: "no_address" } : { ok: true, zone: "KJ", feeCents: 1000, kind: "local" }),
}));
import { db, schema } from "@/lib/db";
import { chooseLinkOption, removedWithOptions } from "@/lib/late-payment";
// loaded here so its own database import is the in-memory one (Z26: the link option now checks the Shabbes hour)
import "@/lib/payments-closed";

// Deep check Nov 28, 2026 S6: "Choose this option" on the payment link tapped twice (double tap, back button, second tab)
describe("deep check Nov 28 S6: pay link option chosen twice", () => {
  it("the item is added once and the other taken item stays on the list", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", sortOrder: 1 }).returning();
    const [castle] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 5 }).returning();
    const [slide] = await db.insert(schema.products).values({ categoryId: c.id, name: "Slide", priceCents: 20000, quantity: 5 }).returning();
    const [a] = await db
      .insert(schema.orders)
      .values({
        status: "PENDING_PAYMENT",
        channel: "PHONE",
        eventDate: "2027-07-12",
        pickupDate: "2027-07-13",
        subtotalCents: 0,
        deliveryAddress: "5 Forest Rd, Kiryas Joel, NY 10950",
        holdExpiresAt: new Date(Date.now() + 600_000),
        linkRemoved: [
          { productId: castle.id, qty: 1, eventDate: "2027-07-12", name: "Castle" },
          { productId: slide.id, qty: 1, eventDate: "2027-07-12", name: "Slide" },
        ],
      })
      .returning();
    const [r] = await removedWithOptions(a.id);
    const opt = r.options.find((o) => o.productId === castle.id)!;
    expect(opt).toBeTruthy();
    const res = await Promise.all([chooseLinkOption(a.id, r.index, opt.productId, opt.date), chooseLinkOption(a.id, r.index, opt.productId, opt.date)]);
    expect(res.filter(Boolean)).toHaveLength(1);
    const items = (await db.select().from(schema.orderItems)).filter((i) => i.productId === castle.id);
    expect(items.reduce((n, i) => n + i.qty, 0)).toBe(1);
    const [after] = (await db.select().from(schema.orders)).filter((o) => o.id === a.id);
    expect(after.linkRemoved.map((x) => x.name)).toEqual(["Slide"]);
  });
});
