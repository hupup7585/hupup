import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Main proof 4 (Dec 3, 2026), checklist A325 (Complete Rental Appendix A p34, "Lead lock (stop others editing)"), the
 * lock side of difference D-6 (the warning side is editPresenceOn / orderEditConflictCheckOn, both kept). Switch
 * editLockOn, Off to start = no lock, as today.
 */
const who = vi.hoisted(() => ({ userId: null as number | null, role: "owner" as string }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: who.userId, role: who.role, name: "Staff" }), requireStaff: async () => ({ userId: who.userId, role: who.role, name: "Staff" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 1500, kind: "area" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createOrderWithItems } from "@/lib/orders";
import { ensurePriced } from "@/lib/order-pricing";
import { editLockHolder, editLockOn, editLockRefusal, editPrefill, noteEditOpened } from "@/lib/edit-order";
import { editOrderAction } from "@/app/admin/(app)/pos/edit-actions";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

let leah = 0;
let dina = 0;
let castle = 0;
const T = (min: number) => new Date(Date.UTC(2027, 0, 5, 15, min));

async function booking(day: string) {
  const r = await createOrderWithItems({ items: [{ productId: castle, qty: 1 }], eventDate: day, channel: "POS", status: "CONFIRMED", customer: { name: "Lock Test", phone: `+1845555${String(7000 + Math.floor(Math.random() * 999))}`, address: "12 Forest Road, Monroe, NY 10950" } });
  if (!r.ok) throw new Error(JSON.stringify(r));
  expect(await ensurePriced(r.orderId)).toBe(true);
  return r.orderId;
}

beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret-that-is-long-enough-123";
  leah = (await db.insert(schema.adminUsers).values({ name: "Leah Lock", phone: "+18455550941", role: "secretary" }).returning())[0].id;
  dina = (await db.insert(schema.adminUsers).values({ name: "Dina Lock", phone: "+18455550942", role: "owner" }).returning())[0].id;
  const [c] = await db.insert(schema.categories).values({ name: "Lock Castles", sortOrder: 1 }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Lock Castle", priceCents: 20000, quantity: 5, active: true }).returning())[0].id;
});

describe("A325: Edit Order lock (editLockOn, Off = today)", () => {
  it("is an Admin switch, Off to start", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).editLockOn).toBe(false);
    expect(configDef("editLockOn")).toBeTruthy();
    expect(editLockOn(SETTING_DEFAULTS as never)).toBe(false);
    expect(editLockOn({ editLockOn: true })).toBe(true);
  });

  it("the first opener holds it 15 minutes; the second is named as locked out; a save or 15 minutes frees it", async () => {
    const order = (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-01-10", pickupDate: "2027-01-11", subtotalCents: 1, totalCents: 1, updatedAt: T(0) } as never).returning())[0].id;
    await noteEditOpened(order, leah, T(1));
    await noteEditOpened(order, dina, T(3));
    expect(await editLockHolder(order, leah, T(4))).toBeNull(); // Leah holds it
    expect(await editLockHolder(order, dina, T(4))).toMatchObject({ name: "Leah Lock" });
    expect(await editLockRefusal(order, dina, T(4))).toMatch(/^Not saved\. This order is locked: Leah Lock opened it to edit at .*Nothing was changed\.$/);
    expect(await editLockHolder(order, dina, T(17))).toBeNull(); // Leah's open is over 15 minutes old; Dina's own is the first now
    await db.update(schema.orders).set({ updatedAt: T(20) }).where(eq(schema.orders.id, order)); // a save
    await noteEditOpened(order, dina, T(21));
    expect(await editLockHolder(order, leah, T(22))).toMatchObject({ name: "Dina Lock" });
  });

  it("Off: a second person's save goes through as today; On: it is refused and the order is unchanged", async () => {
    const id = await booking("2027-06-15");
    // Leah opens Edit Order first
    who.userId = leah;
    who.role = "secretary";
    await noteEditOpened(id, leah);
    // Dina opens it and saves
    who.userId = dina;
    who.role = "owner";
    await noteEditOpened(id, dina);
    const p = (await editPrefill(id))!;
    const off = await editOrderAction(id, { date: p.date, items: p.items, ...p.form, notes: "Off save", thuSun: p.thuSun, loadedAt: p.loadedAt });
    expect(off.ok).toBe(true); // Off: no lock
    await noteEditOpened(id, leah); // Leah opens again after that save, so she holds it now
    await noteEditOpened(id, dina);
    await saveSetting("editLockOn" as never, true as never);
    try {
      const before = (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
      const p2 = (await editPrefill(id))!;
      const on = await editOrderAction(id, { date: p2.date, items: p2.items, ...p2.form, notes: "Locked save", thuSun: p2.thuSun, loadedAt: p2.loadedAt });
      expect(on.ok).toBe(false);
      expect(on.message).toMatch(/locked: Leah Lock/);
      expect((await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].notes).toBe(before.notes);
      // Leah, who holds it, can save
      who.userId = leah;
      who.role = "secretary";
      const mine = await editOrderAction(id, { date: p2.date, items: p2.items, ...p2.form, notes: "Holder save", thuSun: p2.thuSun, loadedAt: p2.loadedAt });
      expect(mine.ok, mine.message).toBe(true);
    } finally {
      await saveSetting("editLockOn" as never, false as never);
    }
  });

  it("the Edit Order page shows the lock only while the switch is on", () => {
    const page = readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8");
    expect(page).toContain("const lockOn = Boolean(editing) && editLockOn(editSt);");
    expect(page).toContain("data-edit-locked");
    expect(readFileSync("src/app/admin/(app)/pos/edit-actions.ts", "utf8")).toContain("if (EO.editLockOn(editSt)) {");
  });
});
