import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Abraham's list (Dec 3, 2026), Admin orders and customers group A: A323 attention flags, A336 time To Be Decided,
   A352 incomplete checkouts, A461 check-in after the event, A480 linked customers, A581 customer pickup sheet.
   Every switch Off = Admin exactly as today. Nothing is sent, charged or deleted. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as L from "@/lib/order-more";

const owner = { userId: 1, role: "owner" };
const sec = { userId: 2, role: "secretary" };
const drv = { userId: 3, role: "delivery" };
const ST = { leadFlagsOn: true, leadFlagList: "Call Back: red\nVIP: Green\nOdd: pink\nVIP: blue" };
async function customer(name: string) {
  const [c] = await db.insert(schema.customers).values({ name, phone: `+1845555${String(Math.floor(Math.random() * 9000) + 1000)}` } as never).returning();
  return c.id as number;
}
async function order(o: Record<string, unknown> = {}) {
  const [cat] = await db.insert(schema.categories).values({ name: `Cat ${Math.random()}` } as never).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 20000, quantity: 3, active: true } as never).returning();
  const [row] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2099-06-01", pickupDate: "2099-06-02", subtotalCents: 20000, totalCents: 20000, ...o } as never).returning();
  await db.insert(schema.orderItems).values({ orderId: row.id, productId: p.id, qty: 2, unitPriceCents: 10000 } as never);
  return row.id as number;
}

describe("order more (A323 A336 A352 A461 A480 A581)", () => {
  it("all Off by default", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    for (const k of ["leadFlagsOn", "orderTbdOn", "incompleteOrdersOn", "autoCheckInOn", "autoCheckInMarkOn", "customerLinksOn", "pickupSheetOn"]) expect(d[k], k).toBe(false);
    expect(L.parseFlags(d.leadFlagList).length).toBeGreaterThan(0);
  });

  it("A323: the Owner's list; flags on orders and inquiries, office staff only, logged", async () => {
    expect(L.parseFlags(ST.leadFlagList)).toEqual([{ name: "Call Back", color: "red" }, { name: "VIP", color: "green" }, { name: "Odd", color: "gray" }]);
    const o = await order();
    await expect(L.setFlag("order", o, "VIP", ST, drv)).rejects.toThrow(/Not allowed/);
    await expect(L.setFlag("order", o, "Nope", ST, sec)).rejects.toThrow(/from the list/);
    expect(await L.setFlag("order", o, "VIP", ST, sec)).toBe(true);
    expect(await L.setFlag("order", o, "VIP", ST, sec)).toBe(false);
    await L.setFlag("order", o, "Call Back", ST, owner);
    expect((await L.flagsFor("order", [o])).get(o)).toEqual({ name: "Call Back", color: "red" });
    await L.setFlag("order", o, "", ST, owner);
    expect((await L.flagsFor("order", [o])).has(o)).toBe(false);
    const [inq] = await db.insert(schema.websiteInquiries).values({ kind: "contact", status: "new", name: "Lead", phone: "+18455550101" } as never).returning();
    await L.setFlag("inquiry", inq.id, "VIP", ST, sec);
    expect((await L.flagsFor("inquiry", [inq.id])).get(inq.id)?.name).toBe("VIP");
    expect((await L.flagsFor("order", [inq.id])).has(inq.id)).toBe(false);
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.flag"))).length).toBe(3);
  });

  it("A336: time To Be Decided per order, logged, no time changed", async () => {
    const o = await order({ deliveryTime: "10:00 AM" });
    expect(await L.tbdOf(o)).toEqual({ delivery: false, pickup: false });
    await expect(L.setTbd(o, { delivery: true, pickup: false }, drv)).rejects.toThrow(/Not allowed/);
    expect(await L.setTbd(o, { delivery: false, pickup: true }, sec)).toBe(true);
    expect(await L.tbdOf(o)).toEqual({ delivery: false, pickup: true });
    expect(await L.setTbd(o, { delivery: false, pickup: true }, sec)).toBe(false);
    const [row] = await db.select().from(schema.orders).where(eq(schema.orders.id, o));
    expect(row.deliveryTime).toBe("10:00 AM");
  });

  it("A352: unpaid ended website checkouts and left phone carts, read only", async () => {
    const now = new Date();
    const web = await order({ channel: "WEB", status: "CANCELLED" });
    const webHeld = await order({ channel: "WEB", status: "HOLD", holdExpiresAt: new Date(now.getTime() - 60_000) });
    const webLive = await order({ channel: "WEB", status: "HOLD", holdExpiresAt: new Date(now.getTime() + 600_000) });
    const paid = await order({ channel: "WEB", status: "CANCELLED", paidCents: 5000 });
    const cart = await order({ channel: "PHONE", status: "CANCELLED" });
    const r = await L.incompleteCheckouts(now);
    const w = r.website.map((x) => x.id);
    expect(w).toEqual(expect.arrayContaining([web, webHeld]));
    expect(w).not.toContain(webLive);
    expect(w).not.toContain(paid);
    expect(r.phone.map((x) => x.id)).toContain(cart);
    expect(r.website.find((x) => x.id === web)!.items).toBe("Castle x2");
  });

  it("A461: lists Delivered orders past the pickup day; marks them only with both switches, Owner only", async () => {
    const old = await order({ status: "DELIVERED", eventDate: "2026-11-20", pickupDate: "2026-11-21" });
    const recent = await order({ status: "DELIVERED", eventDate: "2026-12-01", pickupDate: "2026-12-02" });
    const st = { autoCheckInOn: true, autoCheckInDays: "2" };
    const due = (await L.checkInDue(st, "2026-12-03")).map((o) => o.id);
    expect(due).toContain(old);
    expect(due).not.toContain(recent);
    await expect(L.runCheckIn(st, owner, "2026-12-03")).rejects.toThrow(/turned off/);
    await expect(L.runCheckIn({ ...st, autoCheckInMarkOn: true }, sec, "2026-12-03")).rejects.toThrow(/Owner/);
    const r = await L.runCheckIn({ ...st, autoCheckInMarkOn: true }, owner, "2026-12-03");
    expect(r.done).toContain(old);
    const [row] = await db.select().from(schema.orders).where(eq(schema.orders.id, old));
    expect(row.status).toBe("PICKED_UP");
    const [still] = await db.select().from(schema.orders).where(eq(schema.orders.id, recent));
    expect(still.status).toBe("DELIVERED");
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.auto_check_in"))).length).toBeGreaterThan(0);
  });

  it("A480: link two customers with a relation; both see it; removal kept", async () => {
    const a = await customer("Avi Family");
    const b = await customer("Bracha Family");
    await expect(L.addLink(a, a, "Same Family", sec)).rejects.toThrow(/different/);
    await expect(L.addLink(a, b, "", sec)).rejects.toThrow(/related/);
    await expect(L.addLink(a, 9999999, "Same Family", sec)).rejects.toThrow(/not found/);
    const id = await L.addLink(a, b, "Same Family", sec);
    await expect(L.addLink(b, a, "Same Family", sec)).rejects.toThrow(/already/);
    expect((await L.linksFor(b))[0]).toMatchObject({ otherId: a, label: "Same Family", name: "Avi Family" });
    await L.removeLink(id, owner);
    expect(await L.linksFor(a)).toEqual([]);
    const [row] = await db.select().from(schema.staffEntries).where(eq(schema.staffEntries.id, id));
    expect(row.status).toBe("removed");
  });

  it("A581: the pickup sheet has the items and quantities; its customer words are a marked draft", async () => {
    const o = await order({ deliveryTime: "11:00 AM" });
    const s = await L.pickupSheet(o);
    expect(s!.items).toEqual([{ name: "Castle", qty: 2 }]);
    expect(s!.order.deliveryTime).toBe("11:00 AM");
    expect(await L.pickupSheet(99999999)).toBeNull();
    const lib = readFileSync("src/lib/order-more.ts", "utf8");
    expect(lib).toContain("Settings, New Plan Words");
    const page = readFileSync("src/app/admin/(app)/orders/[id]/pickup-sheet/page.tsx", "utf8");
    expect(page).toContain('approvedWords("pickupSheet", st)');
    expect(page).toContain('approved ? "" : " print:hidden"'); // a draft sheet never prints
  });

  it("pages and actions check the login and the switch", () => {
    const check = (f: string, roles: string, sw: string) => {
      const src = readFileSync(f, "utf8");
      expect(src, f).toContain(roles);
      expect(src, f).toContain(sw);
    };
    check("src/app/admin/(app)/orders/[id]/pickup-sheet/page.tsx", 'requireStaff(["owner", "secretary"])', "pickupSheetOn");
    check("src/app/admin/(app)/orders/incomplete/page.tsx", 'requireStaff(["owner", "secretary"])', "incompleteOrdersOn");
    check("src/app/admin/(app)/orders/check-in/page.tsx", 'requireStaff(["owner"])', "autoCheckInOn");
    check("src/app/admin/(app)/orders/check-in/actions.ts", 'requireStaff(["owner"])', "autoCheckInMarkOn");
    check("src/app/admin/(app)/orders/[id]/more-actions.ts", 'requireStaff(["owner", "secretary"])', "leadFlagsOn");
    check("src/app/admin/(app)/orders/[id]/more-actions.ts", 'requireStaff(["owner", "secretary"])', "orderTbdOn");
    check("src/app/admin/(app)/inquiries/flag-actions.ts", 'requireStaff(["owner", "secretary"])', "leadFlagsOn");
    check("src/app/admin/(app)/customers/[id]/link-actions.ts", 'requireStaff(["owner", "secretary"])', "customerLinksOn");
    for (const f of ["src/app/admin/(app)/orders/[id]/pickup-sheet/page.tsx", "src/app/admin/(app)/orders/incomplete/page.tsx", "src/app/admin/(app)/orders/check-in/page.tsx"]) expect(readFileSync(f, "utf8"), f).toContain("notFound()");
  });
});
