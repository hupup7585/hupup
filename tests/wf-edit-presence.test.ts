import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-4.4-11 (Dec 3, 2026): Edit Order warns when another staff member opened the same order in the last
 * 15 minutes and nobody saved it since. Behind editPresenceOn (default Off). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { noteEditOpened } from "@/lib/edit-order";

let order = 0;
let rivka = 0;
let dovid = 0;
const T = (min: number) => new Date(Date.UTC(2027, 0, 5, 15, min));

beforeAll(async () => {
  rivka = (await db.insert(schema.adminUsers).values({ name: "Desk One Ep", phone: "+18455550931", role: "secretary" }).returning())[0].id;
  dovid = (await db.insert(schema.adminUsers).values({ name: "Desk Two Ep", phone: "+18455550932", role: "owner" }).returning())[0].id;
  order = (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-01-10", pickupDate: "2027-01-11", subtotalCents: 1, totalCents: 1, updatedAt: T(0) } as never).returning())[0].id;
});

describe("WF-4.4-11 someone else is editing this order", () => {
  it("Off by default", () => expect((SETTING_DEFAULTS as Record<string, unknown>).editPresenceOn).toBe(false));
  it("warns the second person within 15 minutes, not the same person, not after 15 minutes, not after a save", async () => {
    expect(await noteEditOpened(order, rivka, T(1))).toBeNull();
    expect(await noteEditOpened(order, rivka, T(2))).toBeNull(); // the same person again
    expect(await noteEditOpened(order, dovid, T(5))).toMatchObject({ name: "Desk One Ep" });
    expect(await noteEditOpened(order, rivka, T(30))).toBeNull(); // Desk Two opened at :05, more than 15 minutes ago
    await noteEditOpened(order, dovid, T(31));
    await db.update(schema.orders).set({ updatedAt: T(33) }).where(eq(schema.orders.id, order));
    expect(await noteEditOpened(order, rivka, T(34))).toBeNull(); // Desk Two saved since
    const opens = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.edit_opened"));
    expect(opens.length).toBe(6);
  });
  it("the Edit Order page warns only while the switch is on", () => {
    const page = readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8");
    // Main proof part 1 (D-6): the opens are also recorded for the lock option; the warning still needs editPresenceOn
    expect(page).toContain("editing && (editPresenceOn(editSt) || orderEditLockOn(editSt)) ? await noteEditOpened(");
    expect(page).toContain("const otherEditor = editPresenceOn(editSt) ? opened : null;");
    expect(page).toContain("data-edit-presence");
  });
});
