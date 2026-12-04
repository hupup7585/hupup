import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-4.1 (Website-First p.5, Dec 3, 2026): Dashboard cards Inventory Problems and Money Problems, off until the
   Owner ticks them in "Cards shown" (setting dashboardCardsOptIn). Read only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => { throw new Error("NEXT_REDIRECT"); } }));

import { db, schema } from "@/lib/db";
import { getSettings, SETTING_DEFAULTS } from "@/lib/settings";
import { inventoryProblems, moneyProblems } from "@/lib/problem-cards";
import { dashboardCardsOff, dashboardCardsOptIn, OPT_IN_CARDS } from "@/lib/dashboard-cards";
import { saveDashboardCardsAction } from "@/app/admin/(app)/dashboard-cards-actions";

const TODAY = "2027-03-01";
let castle = 0;
let customerId = 0;
const order = async (v: Partial<typeof schema.orders.$inferInsert>, items: [number, number][] = []) => {
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId, eventDate: "2027-03-03", pickupDate: "2027-03-03", subtotalCents: 10000, totalCents: 10000, ...v }).returning();
  for (const [productId, qty] of items) await db.insert(schema.orderItems).values({ orderId: o.id, productId, qty, unitPriceCents: 10000 });
  return o.id;
};

beforeAll(async () => {
  customerId = (await db.insert(schema.customers).values({ name: "Cards", phone: "+18455550888" }).returning())[0].id;
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 2, active: true, sortOrder: 1 }).returning())[0].id;
  await db.insert(schema.equipmentUnits).values([
    { productId: castle, code: "CASTLE-01", status: "available" },
    { productId: castle, code: "CASTLE-02", status: "damaged", notes: "torn seam" },
  ]);
});

describe("Inventory Problems and Money Problems cards (WF-4.1, off until ticked)", () => {
  it("both cards are off by default and the existing cards stay on", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).dashboardCardsOptIn).toBe("");
    expect(dashboardCardsOptIn("").size).toBe(0);
    expect(Object.keys(OPT_IN_CARDS)).toEqual(["inventoryProblems", "moneyProblems", "officeQueue", "quotesWaiting", "todayOps"]);
  });
  it("Inventory Problems: overbooked day, sold-out day, unit out of service", async () => {
    await order({ eventDate: "2027-03-03", pickupDate: "2027-03-03" }, [[castle, 3]]); // 3 booked, 2 owned
    await order({ eventDate: "2027-03-05", pickupDate: "2027-03-05" }, [[castle, 2]]); // sold out
    const p = await inventoryProblems(TODAY);
    expect(p.overbooked).toContainEqual(expect.objectContaining({ day: "2027-03-03", booked: 3, owned: 2, name: "Castle" }));
    expect(p.soldOut).toContainEqual(expect.objectContaining({ day: "2027-03-05", owned: 2 }));
    expect(p.units.map((u) => u.code)).toEqual(["CASTLE-02"]);
  });
  it("Money Problems: Needs Attention, balance due soon, credit owed; pending and paid orders are not listed", async () => {
    const na = await order({ status: "NEEDS_ATTENTION" });
    const due = await order({ eventDate: "2027-03-04", pickupDate: "2027-03-04", paidCents: 4000 });
    const later = await order({ eventDate: "2027-04-20", pickupDate: "2027-04-20", paidCents: 0 }); // event not within 7 days
    const credit = await order({ paidCents: 12000 });
    const paid = await order({ paidCents: 10000 });
    const pending = await order({ status: "PENDING_PAYMENT" });
    const p = await moneyProblems(TODAY);
    expect(p.needsAttention.map((o) => o.id)).toContain(na);
    expect(p.balanceDue).toContainEqual({ id: due, eventDate: "2027-03-04", dueCents: 6000 });
    expect(p.creditOwed).toContainEqual({ id: credit, eventDate: "2027-03-03", creditCents: 2000 });
    const all = [...p.needsAttention, ...p.balanceDue, ...p.creditOwed].map((o) => o.id);
    for (const id of [later, paid, pending]) expect(all).not.toContain(id);
  });
  it("ticking a card in Cards shown turns it on; the other cards keep their ticks", async () => {
    const f = new FormData();
    for (const c of ["tasks", "inbox", "failedTexts", "numbers", "charts", "calls", "journey", "upcoming", "moneyProblems"]) f.append("card", c);
    await expect(saveDashboardCardsAction(f)).rejects.toThrow("NEXT_REDIRECT");
    const s = (await getSettings()) as Record<string, unknown>;
    expect([...dashboardCardsOptIn(s.dashboardCardsOptIn)]).toEqual(["moneyProblems"]);
    expect(dashboardCardsOff(s.dashboardCardsOff).size).toBe(0);
  });
});
