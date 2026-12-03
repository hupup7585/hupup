import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check A-06 (Abraham, Dec 2, 2026, 8:40 PM ET): only people saved as "delivery" could be given a stop, so a custom
   driver role or a Secretary who also drives was never in the driver list and their names showed blank. Now Delivery
   logins are drivers as before, and anyone ticked "Can Be Assigned Delivery Stops" is too. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { activeDrivers, assignDriver } from "@/lib/drivers";
import { ACTIONS, PRESET_PERMS } from "@/lib/permissions";

const ids: Record<string, number> = {};
beforeAll(async () => {
  const [driverRole] = await db.insert(schema.staffRoles).values({ name: "Weekend Driver", perms: ["/admin/deliveries", "action:driver"] }).returning();
  const add = async (k: string, v: Partial<typeof schema.adminUsers.$inferInsert>) => {
    [{ id: ids[k] }] = await db.insert(schema.adminUsers).values({ name: k, phone: `+1845555${String(Object.keys(ids).length + 600).padStart(4, "0")}`, role: "secretary", active: true, ...v }).returning();
  };
  await add("Dov Delivery", { role: "delivery" });
  await add("Ruth Office", { role: "secretary" });
  await add("Zev Custom", { role: "secretary", roleId: driverRole.id });
  await add("Old Driver", { role: "delivery", active: false });
  await add("Owner A06", { role: "owner" });
  await db.insert(schema.userPermissionOverrides).values({ userId: ids["Ruth Office"], permission: "action:driver", allowed: false });
});

describe("A-06: who can be given a stop", () => {
  it("the tick exists, and the Delivery preset starts with it", () => {
    expect(ACTIONS.find((a) => a.key === "action:driver")?.label).toBe("Can Be Assigned Delivery Stops");
    expect(PRESET_PERMS.delivery).toContain("action:driver");
    expect(PRESET_PERMS.secretary).not.toContain("action:driver");
  });
  it("today: Delivery logins only; a custom driver role ticked for it joins; never the Owner or an inactive login", async () => {
    expect((await activeDrivers()).map((d) => d.name)).toEqual(["Dov Delivery", "Zev Custom"]);
  });
  it("a Secretary the Owner ticks for one person joins the list and can be assigned", async () => {
    await db.update(schema.userPermissionOverrides).set({ allowed: true });
    expect((await activeDrivers()).map((d) => d.name)).toContain("Ruth Office");
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2030-07-02", pickupDate: "2030-07-02", subtotalCents: 1000 }).returning();
    await assignDriver(o.id, "delivery", ids["Ruth Office"], null);
    await expect(assignDriver(o.id, "pickup", ids["Owner A06"], null)).rejects.toThrow("Choose an active driver.");
    await expect(assignDriver(o.id, "pickup", ids["Old Driver"], null)).rejects.toThrow("Choose an active driver.");
  });
  it("the Deliveries screen shows the name of whoever has the stop", () => {
    const page = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    expect(page).toMatch(/const driverNames = new Map\(\(await db\.select\(\{ id: schema\.adminUsers\.id, name: schema\.adminUsers\.name \}\)\.from\(schema\.adminUsers\)\)/);
  });
});
