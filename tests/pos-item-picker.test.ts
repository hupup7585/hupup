import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Abraham, Nov 28, 2026, 7:44 and 8:03 PM: New booking's item picker per category, with photos, the number still
   available in big letters (exactly what the stock check allows, multi-day and laser pools too), and
   "<Category> - <Item>" names on New booking and the order page. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { itemDisplayName, itemPhoto } from "@/lib/item-name";
import { createOrderWithItems, getOrderWithItems } from "@/lib/orders";
import { availabilityFor } from "@/app/admin/(app)/pos/actions";

const THU = "2027-01-21";
const FRI = "2027-01-22";
const MON = "2027-01-25";
let castle = 0;
let maze6 = 0;
let maze4 = 0;
let guns6 = 0;
beforeAll(async () => {
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("offerThuSunOn", true);
  const [b] = await db.insert(schema.categories).values({ name: "Jumping Balloon", sortOrder: 1, imageUrl: "/api/catalog-photo/catalog/categories/1.jpg" } as never).returning();
  const [l] = await db.insert(schema.categories).values({ name: "Laser Tag and Inflatable Mazes", sortOrder: 2 } as never).returning();
  [{ id: castle }] = await db.insert(schema.products).values({ categoryId: b.id, name: "Wheel Thrill", priceCents: 20000, quantity: 3, imageUrl: "/api/catalog-photo/catalog/products/9.jpg" } as never).returning();
  [{ id: maze6 }, { id: maze4 }, { id: guns6 }] = await db
    .insert(schema.products)
    .values([
      { categoryId: l.id, name: "Inflatable Maze with 6 Laser Guns", priceCents: 20000, quantity: 1, stockGroup: "maze" },
      { categoryId: l.id, name: "Inflatable Maze with 4 Laser Guns", priceCents: 17500, quantity: 1, stockGroup: "maze" },
      { categoryId: l.id, name: "6 Laser Guns", priceCents: 11000, quantity: 3 },
    ] as never)
    .returning();
  // Friday: 2 of the 3 castles, and the maze with 6 guns
  await createOrderWithItems({ items: [{ productId: castle, qty: 2 }, { productId: maze6, qty: 1 }], eventDate: FRI, channel: "POS", status: "CONFIRMED" });
});

/** The number shown is exactly what can be saved: that many books, one more is refused. */
async function matchesStockCheck(productId: number, shown: number, eventDate: string, pickupDate?: string) {
  const more = await createOrderWithItems({ items: [{ productId, qty: shown + 1 }], eventDate, channel: "POS", status: "PENDING_PAYMENT", pickupDate });
  expect(more.ok).toBe(false);
  if (shown > 0) {
    const ok = await createOrderWithItems({ items: [{ productId, qty: shown }], eventDate, channel: "POS", status: "PENDING_PAYMENT", pickupDate });
    expect(ok.ok).toBe(true);
    if (ok.ok) await db.update(schema.orders).set({ status: "CANCELLED" }).where(eq(schema.orders.id, ok.orderId));
  }
}

describe("the big available number", () => {
  it("one day (Thursday, picked up Friday): every castle and the maze is free", async () => {
    const a = await availabilityFor(THU);
    expect(a[castle]).toBe(3);
    await matchesStockCheck(castle, a[castle], THU);
  });
  it("Thursday to Sunday (kept until Monday): Friday's bookings count", async () => {
    const a = await availabilityFor(THU, true);
    expect(a[castle]).toBe(1);
    await matchesStockCheck(castle, a[castle], THU, MON);
    expect(a[maze4]).toBe(0); // the one maze is out on Friday (both maze items share it)
    await matchesStockCheck(maze4, a[maze4], THU, MON);
  });
  it("laser pools: the maze with 6 guns uses a 6-gun set from the shared pool", async () => {
    const a = await availabilityFor(FRI);
    expect(a[maze6]).toBe(0);
    await matchesStockCheck(maze6, a[maze6], FRI);
    await matchesStockCheck(guns6, a[guns6], FRI);
    await matchesStockCheck(castle, a[castle], FRI);
  });
});

describe("names and photos", () => {
  it("<Category> - <Item>, the item's photo or else its category's", async () => {
    expect(itemDisplayName("Jumping Balloon", "Wheel Thrill")).toBe("Jumping Balloon - Wheel Thrill");
    expect(itemDisplayName(null, "Wheel Thrill")).toBe("Wheel Thrill");
    expect(itemPhoto({ imageUrl: null }, { imageUrl: "/c.jpg" })).toBe("/c.jpg");
    expect(itemPhoto({ imageUrl: "/p.jpg" }, { imageUrl: "/c.jpg" })).toBe("/p.jpg");
    expect(itemPhoto({ imageUrl: null }, null)).toBeNull();
    const r = await createOrderWithItems({ items: [{ productId: castle, qty: 1 }, { productId: guns6, qty: 1 }], eventDate: "2027-02-10", channel: "POS", status: "PENDING_PAYMENT" });
    expect(r.ok).toBe(true);
    const full = await getOrderWithItems(r.ok ? r.orderId : 0);
    const c = full!.items.find((i) => i.productId === castle)!;
    expect(c.name).toBe("Wheel Thrill"); // texts and phone lines keep the item name alone
    expect(itemDisplayName(c.categoryName, c.name)).toBe("Jumping Balloon - Wheel Thrill");
    expect(c.imageUrl).toBe("/api/catalog-photo/catalog/products/9.jpg");
    expect(full!.items.find((i) => i.productId === guns6)!.imageUrl).toBeNull();
  });
  it("New booking and the order page show them", () => {
    const pos = readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8");
    for (const x of ["data-pos-category", "data-pos-photo", "data-pos-available", "itemDisplayName(c.name, p.name)", "text-xl font-black", "text-[#C83A2F]", "availabilityFor(date, thuSun)"]) expect(pos).toContain(x);
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain("itemDisplayName(i.categoryName, i.name)");
  });
});
