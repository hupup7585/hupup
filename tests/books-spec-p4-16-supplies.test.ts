import { describe, expect, it, vi } from "vitest";

/* Books Spec P4-16 to P4-18 (Dec 3, 2026): supplies stock; off to start; no negative stock without the Owner. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { addSupply, lowStockReminders, moveSupply, suppliesOn, supplyStock } from "@/lib/books-supplies";

const staff = { role: "manager", userId: 3 };
const owner = { role: "owner", userId: null };

describe("Books Spec P4-16 to P4-18: supplies", () => {
  it("off to start: no reminders", async () => {
    expect(await suppliesOn()).toBe(false);
    expect(await lowStockReminders("2026-12-03")).toEqual([]);
  });
  it("on hand, reserved, available, damaged, low stock", async () => {
    await saveSetting("booksSupplies", "on");
    const s = await addSupply("Cleaning wipes", "packs", 5, 3);
    await expect(addSupply("cleaning WIPES", "", 0, 3)).rejects.toThrow(/already on the list/);
    await moveSupply({ supplyId: s.id, kind: "received", qty: 20 }, staff);
    await moveSupply({ supplyId: s.id, kind: "used", qty: 4 }, staff);
    await moveSupply({ supplyId: s.id, kind: "reserved", qty: 9, orderId: 12 }, staff);
    await expect(moveSupply({ supplyId: s.id, kind: "damaged", qty: 1 }, staff)).rejects.toThrow(/reason/);
    await moveSupply({ supplyId: s.id, kind: "damaged", qty: 1, reason: "Wet" }, staff);
    let [x] = await supplyStock();
    expect(x).toMatchObject({ onHand: 15, reserved: 9, available: 6, damaged: 1, low: false });
    await expect(moveSupply({ supplyId: s.id, kind: "released", qty: 10 }, staff)).rejects.toThrow(/Only 9/);
    await moveSupply({ supplyId: s.id, kind: "used", qty: 2 }, staff);
    [x] = await supplyStock();
    expect(x).toMatchObject({ onHand: 13, available: 4, low: true });
    expect((await lowStockReminders("2026-12-03"))[0].label).toMatch(/Low stock: Cleaning wipes \(4 packs available, reorder at 5\); order it yourself/);
  });
  it("never below zero without the Owner's override and a reason; counts set on hand", async () => {
    const [x] = await supplyStock();
    await expect(moveSupply({ supplyId: x.id, kind: "used", qty: 14 }, staff)).rejects.toThrow(/Only the Owner can go below zero/);
    await expect(moveSupply({ supplyId: x.id, kind: "used", qty: 14, override: true, reason: "late entry" }, staff)).rejects.toThrow(/Only the Owner/);
    await expect(moveSupply({ supplyId: x.id, kind: "used", qty: 14, override: true }, owner)).rejects.toThrow(/Write why/);
    const m = await moveSupply({ supplyId: x.id, kind: "used", qty: 14, override: true, reason: "Used before it was received" }, owner);
    expect(m.override).toBe(true);
    expect((await supplyStock())[0].onHand).toBe(-1);
    await expect(moveSupply({ supplyId: x.id, kind: "counted", qty: 8 }, staff)).rejects.toThrow(/reason/);
    await moveSupply({ supplyId: x.id, kind: "counted", qty: 8, reason: "Shelf count" }, staff);
    expect((await supplyStock())[0].onHand).toBe(8);
    expect((await db.select().from(schema.bookSupplyMoves)).length).toBe(7);
    expect((await db.select().from(schema.auditLog)).filter((a) => a.action === "books.supply_moved").length).toBe(7);
  });
});
