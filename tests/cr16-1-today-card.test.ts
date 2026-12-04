import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* New plan CR-16-1 + CR-16-6 (approved Dec 3, 2026): the Dashboard's Today card (opt-in, off until ticked). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { OPT_IN_CARDS, dashboardCardsOptIn } from "@/lib/dashboard-cards";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { todayOps } from "@/lib/today-card";

const TODAY = "2027-05-04"; // a Tuesday
const order = async (v: Record<string, unknown>) => (await db.insert(schema.orders).values({ channel: "PHONE", subtotalCents: 1, totalCents: 1, ...v } as never).returning())[0].id;

describe("CR-16-1 Today card", () => {
  it("is opt-in: not shown until ticked", () => {
    expect("todayOps" in OPT_IN_CARDS).toBe(true);
    expect(dashboardCardsOptIn((SETTING_DEFAULTS as Record<string, unknown>).dashboardCardsOptIn).has("todayOps" as never)).toBe(false);
    expect(readFileSync("src/app/admin/(app)/page.tsx", "utf8")).toMatch(/onOpt\("todayOps"\)/);
  });
  it("counts today's stops and done ones, names drivers, lists stops without a driver", async () => {
    const [d] = await db.insert(schema.adminUsers).values({ name: "Yossi", phone: "+18455550111", role: "delivery" } as never).returning();
    await order({ status: "DELIVERED", eventDate: TODAY, pickupDate: "2027-05-05", deliveryDriverId: d.id });
    await order({ status: "CONFIRMED", eventDate: TODAY, pickupDate: "2027-05-05" });
    const p = await order({ status: "PICKED_UP", eventDate: "2027-05-03", pickupDate: TODAY, pickupDriverId: d.id });
    const tomorrow = await order({ status: "CONFIRMED", eventDate: "2027-05-05", pickupDate: "2027-05-06", deliveryDriverId: d.id });
    await order({ status: "PENDING_PAYMENT", eventDate: TODAY, pickupDate: "2027-05-05" }); // not paid: not counted
    const t = await todayOps(TODAY);
    expect(t.deliveries).toEqual({ total: 2, done: 1 });
    expect(t.pickups).toEqual({ total: 1, done: 1 });
    expect(t.drivers).toEqual(["Yossi"]);
    // today's undelivered stop with no driver, and both pickups tomorrow (none has a pickup driver) are listed
    const keys = t.noDriver.map((s) => `${s.stop}:${s.day}`);
    expect(keys).toContain(`delivery:${TODAY}`);
    expect(t.noDriver.some((s) => s.orderId === p)).toBe(false);
    expect(t.noDriver.some((s) => s.orderId === tomorrow && s.stop === "delivery")).toBe(false);
  });
});
