import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* New plan A313 / A634 (Main, Dec 3, 2026): a sales rep on each order and each rep's orders and leads.
   Switch salesRepsOn, Off by default. Nothing is sent; nothing is deleted. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as L from "@/lib/sales-reps";

const owner = { userId: 1, role: "owner" };
async function staff(name: string, role = "secretary") {
  const [u] = await db.insert(schema.adminUsers).values({ name, role, phone: `+1845555${String(Math.floor(Math.random() * 9000) + 1000)}`, active: true } as never).returning();
  return u.id as number;
}
async function order(eventDate: string, status = "CONFIRMED") {
  const [o] = await db.insert(schema.orders).values({ status, channel: "PHONE", eventDate, pickupDate: eventDate, subtotalCents: 20000, totalCents: 20000 } as never).returning();
  return o.id as number;
}

describe("A313 A634 sales reps", () => {
  it("is Off by default", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).salesRepsOn).toBe(false);
    expect(L.salesRepsOn(SETTING_DEFAULTS as unknown as Record<string, unknown>)).toBe(false);
  });

  it("sets, changes and clears the rep, logging each change; never a Delivery login", async () => {
    const sara = await staff("Sara Rep");
    const leah = await staff("Leah Rep");
    const drv = await staff("Driver Dan", "delivery");
    const o = await order("2099-06-01");
    await expect(L.setRep(o, sara, { userId: 2, role: "delivery" })).rejects.toThrow(/Not allowed/);
    await expect(L.setRep(o, drv, owner)).rejects.toThrow(/office staff/);
    expect(await L.setRep(o, sara, owner)).toBe(true);
    expect(await L.setRep(o, sara, owner)).toBe(false);
    expect(await L.repOf(o)).toBe(sara);
    await L.setRep(o, leah, owner);
    expect(await L.repOf(o)).toBe(leah);
    await L.setRep(o, null, owner);
    expect(await L.repOf(o)).toBeNull();
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.sales_rep"));
    expect(log.length).toBe(3);
    expect((await L.repChoices()).some((r) => r.id === drv)).toBe(false);
  });

  it("the board lists each rep's upcoming open orders and open leads", async () => {
    const rep = await staff("Board Rep");
    const up = await order("2099-07-01");
    const past = await order("2020-01-01");
    const cancelled = await order("2099-07-02", "CANCELLED");
    for (const id of [up, past, cancelled]) await L.setRep(id, rep, owner);
    await db.insert(schema.websiteInquiries).values([
      { kind: "event", status: "assigned", name: "Open Lead", phone: "+18455550111", assignedTo: rep },
      { kind: "event", status: "converted", name: "Done Lead", phone: "+18455550112", assignedTo: rep },
    ] as never);
    const b = (await L.repBoard("2026-12-03")).find((r) => r.id === rep)!;
    expect(b.orders.map((o) => o.id)).toEqual([up]);
    expect(b.totalCents).toBe(20000);
    expect(b.leads.map((l) => l.name)).toEqual(["Open Lead"]);
  });

  it("the page and the action need an office login and the switch", () => {
    const page = readFileSync("src/app/admin/(app)/sales-reps/page.tsx", "utf8");
    const act = readFileSync("src/app/admin/(app)/sales-reps/actions.ts", "utf8");
    expect(page).toContain('requireStaff(["owner", "secretary"])');
    expect(page).toContain("notFound()");
    expect(act).toContain('requireStaff(["owner", "secretary"])');
    expect(act).toContain("salesRepsOn");
  });
});
