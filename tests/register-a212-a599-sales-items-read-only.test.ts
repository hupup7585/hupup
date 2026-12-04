import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Feature register A212 (sales items, sold not rented: take one from Supplies Stock) and A599 (look-only sign-ins),
   Dec 3, 2026. Both start Off = today. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { addService, removeService } from "@/lib/order-services";
import { addSupply, moveSupply, supplyStock } from "@/lib/books-supplies";
import { parseSalesItems, supplyForService } from "@/lib/sales-items";
import { READ_ONLY_PERM, readOnlyRefusal, readOnlyUsersOn } from "@/lib/read-only-users";
import { ACTIONS, isPerm } from "@/lib/permissions";

async function order() {
  const [c] = await db.insert(schema.customers).values({ name: "Sales Test", phone: "8455550199" }).returning();
  const [o] = await db.insert(schema.orders).values({ channel: "POS", customerId: c.id, eventDate: "2027-07-12", pickupDate: "2027-07-13", subtotalCents: 10000, status: "CONFIRMED" } as never).returning();
  return o.id as number;
}
const moves = async (supplyId: number) => db.select().from(schema.bookSupplyMoves).where(eq(schema.bookSupplyMoves.supplyId, supplyId));

describe("A212: sales items take from Supplies Stock", () => {
  it("the list is checked; Off finds nothing", () => {
    expect(parseSalesItems("Popcorn Kit: Popcorn Packs\n\nCups: Paper Cups")).toEqual([{ service: "Popcorn Kit", supply: "Popcorn Packs" }, { service: "Cups", supply: "Paper Cups" }]);
    expect(parseSalesItems("Popcorn Kit Popcorn Packs")).toBeNull();
    expect(parseSalesItems("")).toEqual([]);
    expect(supplyForService({ salesItemSupplies: "Popcorn Kit: Popcorn Packs" }, "popcorn kit")).toBeNull();
    expect(supplyForService({ salesItemsOn: true, salesItemSupplies: "Popcorn Kit: Popcorn Packs" }, "popcorn kit")).toBe("Popcorn Packs");
    expect(SETTING_DEFAULTS.salesItemsOn).toBe(false);
    expect(SETTING_DEFAULTS.salesItemSupplies).toBe("");
  });
  it("Off (today): adding the service moves no stock", async () => {
    const s = await addSupply("Popcorn Packs", "packs", 0, null);
    await moveSupply({ supplyId: s.id, kind: "received", qty: 10 }, { role: "owner", userId: null });
    await saveSetting("salesItemSupplies", "Popcorn Kit: Popcorn Packs");
    const id = await order();
    await addService(id, { name: "Popcorn Kit", amount: "15" }, null);
    expect((await moves(s.id)).length).toBe(1);
  });
  it("On: adding takes one, removing puts it back; other services change nothing", async () => {
    await saveSetting("salesItemsOn", true as never);
    const [s] = await db.select().from(schema.bookSupplies).where(eq(schema.bookSupplies.name, "Popcorn Packs"));
    const id = await order();
    const row = await addService(id, { name: "popcorn kit", amount: "15" }, null);
    await addService(id, { name: "Setup", amount: "50" }, null);
    const after = await moves(s.id);
    expect(after.map((m) => [m.kind, m.qty, m.orderId])).toEqual([["received", 10, null], ["used", 1, id]]);
    expect((await supplyStock()).find((x) => x.id === s.id)?.onHand).toBe(9);
    await removeService(id, row.id, null);
    expect((await moves(s.id)).at(-1)).toMatchObject({ kind: "received", qty: 1, orderId: id });
    expect((await supplyStock()).find((x) => x.id === s.id)?.onHand).toBe(10);
  });
});

describe("A599: look-only sign-ins", () => {
  it("Off (today) or the Owner or opening a screen: never refused", () => {
    const look = new Set([READ_ONLY_PERM, "/admin/orders"]);
    expect(readOnlyUsersOn({})).toBe(false);
    expect(readOnlyUsersOn({ readOnlyUsersOn: true })).toBe(true);
    expect(readOnlyRefusal(false, look, true)).toBeNull();
    expect(readOnlyRefusal(true, null, true)).toBeNull();
    expect(readOnlyRefusal(true, look, false)).toBeNull();
    expect(readOnlyRefusal(true, new Set(["/admin/orders"]), true)).toBeNull();
  });
  it("On: a button press by someone with the Look Only tick is refused", () => {
    expect(readOnlyRefusal(true, new Set([READ_ONLY_PERM]), true)).toMatch(/look only/);
  });
  it("the tick is on Staff > Roles and the server checks it on every button press", () => {
    expect(isPerm(READ_ONLY_PERM)).toBe(true);
    expect(ACTIONS.find((a) => a.key === READ_ONLY_PERM)?.label).toBe("Look Only: Every Change Is Refused");
    const auth = readFileSync("src/lib/auth.ts", "utf8");
    expect(auth).toContain("await readOnlyGate(s);");
    expect(SETTING_DEFAULTS.readOnlyUsersOn).toBe(false);
  });
});
