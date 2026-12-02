import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Phone Line session's report (Dec 1, 2026): Setup added on the phone was written in the order history as "by the
 * customer on the pay page". applySetupChoice now says where it was chosen: the phone (history "by the customer on the
 * phone", note "Chosen by the customer on the phone") or the pay page (as before). A Setup line from either one is the
 * customer's own: the other one sees it, replaces or removes it, and a line staff added in Admin is never touched.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETUP_NOTE, SETUP_NOTE_PHONE, applySetupChoice, isCustomerSetupNote } from "@/lib/setup-addon";

let productId = 0;
beforeAll(async () => {
  const [cat] = await db.insert(schema.categories).values({ name: "Jumping balloons" }).returning();
  productId = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 15000, quantity: 5 }).returning())[0].id;
  await db.insert(schema.serviceCatalog).values({ name: "Setup", priceCents: 9000 });
});
async function order() {
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2026-12-14", pickupDate: "2026-12-15", deliveryAddress: "12 Forest Road, Monroe, NY 10950", subtotalCents: 15000, deliveryFeeCents: 1000, taxPercent: "8.125", taxCents: 1300, totalCents: 17300, holdExpiresAt: new Date(Date.now() + 3600_000) }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId, qty: 1, unitPriceCents: 15000 });
  return o.id;
}
const history = async (id: number) => (await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, id))).map((h) => h.reason ?? "");
const lines = async (id: number) => db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, id));

describe("Setup: the order history says where the customer chose it", () => {
  it("on the phone: 'by the customer on the phone', with the phone note; taken off the same way", async () => {
    const id = await order();
    expect(await applySetupChoice(id, true, "phone")).toBe(true);
    expect((await lines(id)).map((l) => l.note)).toEqual([SETUP_NOTE_PHONE]);
    expect((await history(id)).some((h) => /^Service added: Setup \$\d+\.\d\d( \(taxable\))? by the customer on the phone$/.test(h))).toBe(true);
    expect((await history(id)).some((h) => h.includes("on the pay page"))).toBe(false);
    expect(await applySetupChoice(id, false, "phone")).toBe(true);
    expect(await lines(id)).toEqual([]);
    expect((await history(id)).some((h) => /^Service removed: Setup \$\d+\.\d\d by the customer on the phone$/.test(h))).toBe(true);
  });

  it("on the pay page: as before ('by the customer on the pay page')", async () => {
    const id = await order();
    await applySetupChoice(id, true);
    expect((await lines(id)).map((l) => l.note)).toEqual([SETUP_NOTE]);
    expect((await history(id)).some((h) => h.endsWith("by the customer on the pay page"))).toBe(true);
  });

  it("chosen on the phone, then unticked on the pay page: the same line comes off (one Setup line at most)", async () => {
    const id = await order();
    await applySetupChoice(id, true, "phone");
    expect(isCustomerSetupNote((await lines(id))[0].note)).toBe(true);
    await applySetupChoice(id, false);
    expect(await lines(id)).toEqual([]);
  });

  it("a Setup line staff added in Admin is never touched", async () => {
    const id = await order();
    await db.insert(schema.orderServices).values({ orderId: id, name: "Setup", amountCents: 9000, taxable: false, note: "Added by staff", showNoteOnReceipt: false });
    await applySetupChoice(id, false, "phone");
    expect((await lines(id)).map((l) => l.note)).toEqual(["Added by staff"]);
    expect(isCustomerSetupNote("Added by staff")).toBe(false);
  });
});
