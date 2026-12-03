import { beforeEach, describe, expect, it, vi } from "vitest";

/* New plan WF-8-7 (Website-First p.8, Dec 3, 2026): more driver steps behind the switch moreDriverStagesOn (Off = today's
   six). Each step is saved with its time and driver and never changes the order's status. */

const h = vi.hoisted(() => ({ staff: { userId: 0, role: "delivery" as string, name: "Moshe" }, emails: [] as { to: string; subject: string; text: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", () => ({ requireStaff: async () => h.staff, currentStaff: async () => h.staff }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/notify", () => ({ sendOrderText: async () => ({ texted: true, emailed: false, message: "" }), sendSms: async () => ({ sent: true }), sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }) }));

import { eq } from "drizzle-orm";
import { todayISO } from "@/lib/dates";
import { db, schema } from "@/lib/db";
import { EXTRA_STAGES, stageOf, stagesFor } from "@/lib/delivery-stages";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { readFileSync } from "node:fs";
import { markDoneAction, stageAction } from "@/app/admin/deliveries/actions";

let driver = 0;
let orderId = 0;
beforeEach(async () => {
  if (!driver) {
    driver = (await db.insert(schema.adminUsers).values({ name: "Moshe", role: "delivery", phone: "+18455550411" }).returning())[0].id;
    const today = todayISO();
    orderId = (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: today, pickupDate: today, deliveryDriverId: driver, pickupDriverId: driver, deliveryAddress: "12 Forest Road, Monroe" }).returning())[0].id;
  }
  h.staff = { userId: driver, role: "delivery", name: "Moshe" };
});

describe("more driver steps (WF-8-7)", () => {
  it("Off (default): the extra steps are refused, nothing is saved", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).moreDriverStagesOn).toBe(false);
    expect((await stageAction(orderId, "delivery", "loaded" as never)).ok).toBe(false);
    expect(await stageOf(orderId, "delivery")).toBe("booked");
  });
  it("On: each step is saved with its time and driver, in the right order of the stop, and the status never changes", async () => {
    await saveSetting("moreDriverStagesOn" as never, true as never);
    try {
      expect(EXTRA_STAGES.delivery).toEqual(["accepted", "loaded", "arrived"]);
      for (const s of EXTRA_STAGES.delivery) {
        const r = await stageAction(orderId, "delivery", s as never);
        expect(r.ok, r.message).toBe(true);
      }
      expect((await stagesFor([orderId])).get(`${orderId}-delivery`)?.history.map((x) => [x.stage, x.userId])).toEqual([["accepted", driver], ["loaded", driver], ["arrived", driver]]);
      const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
      expect(o.status).toBe("CONFIRMED");
      expect((await stageAction(orderId, "delivery", "returned" as never)).message).toMatch(/isn't used for this stop/); // a pickup step
      expect((await stageAction(orderId, "pickup", "accepted" as never)).message).toMatch(/delivered first/);
      expect((await stageAction(orderId, "pickup", "returned" as never)).message).toMatch(/picked up first/);
      expect((await markDoneAction(orderId, "delivery")).ok).toBe(true); // Delivered still works after the extra steps
      expect((await stageAction(orderId, "pickup", "arrived" as never)).ok).toBe(true);
      expect((await markDoneAction(orderId, "pickup")).ok).toBe(true);
      expect((await stageAction(orderId, "pickup", "returned" as never)).ok).toBe(true);
      expect((await stageAction(orderId, "pickup", "inspected" as never)).ok).toBe(true);
      const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
      expect(after.status).toBe("PICKED_UP");
      const log = (await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, String(orderId)))).map((l) => l.action);
      expect(log).toEqual(expect.arrayContaining(["delivery.accepted", "delivery.loaded", "delivery.arrived", "delivery.returned", "delivery.inspected"]));
    } finally {
      await saveSetting("moreDriverStagesOn" as never, false as never);
    }
  });
  it("audit: an extra step is a record only; a reported problem stays the stop's stage", async () => {
    const [o2] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: todayISO(), pickupDate: todayISO(), subtotalCents: 1000 } as never).returning();
    await db.insert(schema.deliveryEvents).values([
      { orderId: o2.id, stop: "delivery", stage: "out_for_delivery", note: null, userId: null },
      { orderId: o2.id, stop: "delivery", stage: "problem", note: "Gate locked", userId: null },
      { orderId: o2.id, stop: "delivery", stage: "arrived", note: null, userId: null },
    ] as never);
    const now = (await stagesFor([o2.id])).get(`${o2.id}-delivery`)!;
    expect([now.stage, now.note, now.steps]).toEqual(["problem", "Gate locked", ["arrived"]]);
    expect(await stageOf(o2.id, "delivery")).toBe("problem");
    expect(readFileSync("src/app/admin/deliveries/StopActions.tsx", "utf8")).toContain("!stepsDone?.includes(s)");
  });
  it("Deliveries shows the buttons only while the switch is on", () => {
    expect(readFileSync("src/app/admin/deliveries/page.tsx", "utf8")).toContain("extraStages={moreStages ? EXTRA_STAGES[stop] : undefined}");
  });
});
