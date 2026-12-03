import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Message 82 items 1-3 (Abraham, START EDIT ORDER, Wed Dec 2, 2026, 12:10 PM ET): Edit Order on every Orders row,
   Edit Order on the order page (not Cancelled, including Awaiting payment), and Edit on the order page's Customer card.
   No real orders: an in-memory database only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const who = { role: "secretary" };
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: who.role, name: "Sara" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { canEditOrder } from "@/lib/edit-order";
import { canEditCustomerCard, splitName } from "@/lib/customer-card-edit";
import { editCustomerCardAction } from "@/app/admin/(app)/orders/[id]/customer-card-actions";

async function order(status: string) {
  const [c] = await db.insert(schema.customers).values({ name: "Moshe Klein", phone: "+18455550101", email: "m@example.com" }).returning();
  const [o] = await db.insert(schema.orders).values({ customerId: c.id, status: status as never, channel: "POS", eventDate: "2027-01-10", pickupDate: "2027-01-11", subtotalCents: 10000, totalCents: 10000, paidCents: 10000, deliveryAddress: "1 Main St, Monroe NY", notes: "Side gate" } as never).returning();
  return o.id;
}

describe("Message 82: Edit Order", () => {
  it("1 and 2: the Edit Order button shows on every order except Cancelled (and a caller's cart), including Awaiting payment", () => {
    expect(canEditOrder("secretary", "PENDING_PAYMENT")).toBe(true);
    expect(canEditOrder("owner", "CONFIRMED")).toBe(true);
    expect(canEditOrder("owner", "CANCELLED")).toBe(false);
    expect(canEditOrder("delivery", "CONFIRMED")).toBe(false);
    const list = readFileSync("src/app/admin/(app)/orders/page.tsx", "utf8");
    expect(list).toContain("canEditOrder(staff.role, o.status, editSt, editR) && <Link");
    expect(list).toContain("/admin/pos?edit=${o.id}");
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain("data-edit-order-button>Edit Order</Link>");
  });

  it("3: the Customer card Edit saves the customer, adds a Status History line, and is refused when not allowed", async () => {
    expect(canEditCustomerCard("secretary", "PENDING_PAYMENT")).toBe(true);
    expect(canEditCustomerCard("secretary", "DELIVERED")).toBe(false);
    expect(canEditCustomerCard("delivery", "CONFIRMED")).toBe(false);
    expect(splitName("Moshe Yosef Klein")).toEqual({ firstName: "Moshe", lastName: "Yosef Klein" });
    const id = await order("CONFIRMED");
    const base = { firstName: "Moshe", lastName: "Klein", phone: "(845) 555-0101", email: "m@example.com", address: "1 Main St, Monroe NY", instructions: "Side gate" };
    expect(await editCustomerCardAction(id, base)).toEqual({ ok: true, message: "Saved", changed: [] });
    expect((await editCustomerCardAction(id, { ...base, email: "not-an-email" })).ok).toBe(false);
    const r = await editCustomerCardAction(id, { ...base, lastName: "Klein-Weiss", instructions: "Front door" });
    expect(r).toEqual({ ok: true, message: "Saved", changed: ["lastName", "instructions"] });
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(o.notes).toBe("Front door");
    const [c] = await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId!));
    expect(c.name).toBe("Moshe Klein-Weiss");
    const hist = await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, id));
    expect(hist.some((h) => h.reason === "Customer changed by Sara: last name and instructions")).toBe(true);
    const done = await order("DELIVERED");
    expect((await editCustomerCardAction(done, base)).ok).toBe(false);
    expect((await editCustomerCardAction(2147483648, base)).ok).toBe(false); // a crafted id gets "not found"
    who.role = "delivery";
    expect((await editCustomerCardAction(id, base)).ok).toBe(false);
    who.role = "secretary";
  });

  it("open question: Edit Order on Delivered orders follows the Owner's switch (on, as today)", async () => {
    const { editDeliveredOn } = await import("@/lib/edit-order");
    expect(canEditOrder("owner", "DELIVERED")).toBe(true); // today
    expect(canEditOrder("owner", "DELIVERED", { editDeliveredOrders: "yes" })).toBe(true);
    expect(canEditOrder("owner", "DELIVERED", { editDeliveredOrders: "no" })).toBe(false);
    expect(canEditOrder("owner", "PICKED_UP", { editDeliveredOrders: "no" })).toBe(false);
    expect(canEditOrder("owner", "CONFIRMED", { editDeliveredOrders: "no" })).toBe(true); // other orders are not affected
    expect(editDeliveredOn({})).toBe(true);
    for (const f of ["src/app/admin/(app)/orders/page.tsx", "src/app/admin/(app)/orders/[id]/page.tsx", "src/app/admin/(app)/pos/page.tsx", "src/app/admin/(app)/pos/edit-actions.ts"]) {
      expect(readFileSync(f, "utf8")).toMatch(/canEditOrder\([^)]*status, /);
    }
  });

  it("3: the order page shows the Customer card Edit only when allowed", () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain("canEditCustomerCard(staff.role, o.status) && (");
    expect(page).toContain("<CustomerCardEdit");
  });
});
