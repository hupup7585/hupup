import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Abraham's list (Dec 3, 2026, 2:52 PM ET), Admin: A293 / CR-B52 Duplicate Order (choose the parts) and A294 order
   templates. Both switches Off; the old order is only read and nothing is booked, charged or sent. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as C from "@/lib/order-copy";

async function setup() {
  const [cat] = await db.insert(schema.categories).values({ name: "Dup Cat", slug: `dup-${Math.random()}` } as never).returning();
  const [p1] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", slug: `castle-${Math.random()}`, priceCents: 10000, quantity: 3 } as never).returning();
  const [p2] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Slide", slug: `slide-${Math.random()}`, priceCents: 20000, quantity: 2 } as never).returning();
  const [c] = await db.insert(schema.customers).values({ name: "Dup Customer", phone: "+18455550611", email: "dup@example.com" }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-06-01", pickupDate: "2027-06-02", subtotalCents: 40000, totalCents: 40000, customerId: c.id, deliveryAddress: "1 Main St, Monroe NY", notes: "Back yard" } as never).returning();
  await db.insert(schema.orderItems).values([{ orderId: o.id, productId: p1.id, qty: 2, unitPriceCents: 10000 }, { orderId: o.id, productId: p2.id, qty: 1, unitPriceCents: 20000 }]);
  return { o, p1, p2 };
}

describe("duplicate order and templates", () => {
  it("both Off by default", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.orderDuplicateOn, d.orderTemplatesOn]).toEqual([false, false]);
    expect(C.orderDuplicateOn(d) || C.orderTemplatesOn(d)).toBe(false);
  });
  it("copies only the chosen parts, never the date or money, and leaves the old order alone", async () => {
    const { o, p1, p2 } = await setup();
    const all = await C.copyPrefill(o.id, C.parseParts(""));
    expect(all).toMatchObject({ items: { [p1.id]: 2, [p2.id]: 1 }, name: "Dup Customer", email: "dup@example.com", address: "1 Main St, Monroe NY", notes: "Back yard" });
    expect(all?.phone).toMatch(/555.*0611/);
    expect(all && "date" in all).toBe(false);
    const itemsOnly = await C.copyPrefill(o.id, C.parseParts("items,bogus"));
    expect(itemsOnly).toMatchObject({ name: "", phone: "", email: "", address: "", notes: "" });
    expect(Object.keys(itemsOnly!.items).length).toBe(2);
    const custOnly = await C.copyPrefill(o.id, ["customer"]);
    expect(custOnly?.items).toEqual({});
    expect(await C.copyPrefill(999999, ["items"])).toBeNull();
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect([after.status, after.totalCents, after.paidCents]).toEqual(["CONFIRMED", 40000, o.paidCents]);
  });
  it("templates: saved with a name, loaded without customer details, taken off the list (never deleted), logged", async () => {
    const { p1 } = await setup();
    await expect(C.saveTemplate(" ", { [p1.id]: 1 }, "", 1)).rejects.toBeInstanceOf(C.TemplateError);
    await expect(C.saveTemplate("Empty", { abc: 2 }, "", 1)).rejects.toBeInstanceOf(C.TemplateError);
    const id = await C.saveTemplate("School Day Package", { [p1.id]: 150 }, "", 1);
    expect((await C.listTemplates()).map((t) => t.name)).toContain("School Day Package");
    const seed = await C.templatePrefill(id);
    expect(seed).toMatchObject({ items: { [p1.id]: 99 }, name: "", phone: "", from: { kind: "template", label: "School Day Package" } });
    expect(await C.removeTemplate(id, 1)).toBe(true);
    expect(await C.removeTemplate(id, 1)).toBe(false);
    expect(await C.templatePrefill(id)).toBeNull();
    expect((await db.select().from(schema.orderTemplates).where(eq(schema.orderTemplates.id, id))).length).toBe(1);
    const acts = (await db.select().from(schema.auditLog)).map((a) => a.action);
    expect(acts).toEqual(expect.arrayContaining(["order_template.save", "order_template.remove"]));
  });
  it("wired: order page box behind both switches, New Booking reads copy/template only when on and never for edits or quotes", () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain("data-duplicate-order");
    expect(page).toMatch(/if \(!dupOn && !tplOn\) return null/);
    const pos = readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8");
    expect(pos).toMatch(/!editing && !quotePrefill && oc\.orderDuplicateOn\(stRec\)/);
    expect(pos).toMatch(/oc\.orderTemplatesOn\(stRec\)/);
    const form = readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8");
    expect(form).toContain("const cs = !edit && !qp ? (props.copy ?? null) : null;");
  });
});
