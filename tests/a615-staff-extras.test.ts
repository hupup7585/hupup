import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Abraham's list (Dec 3, 2026, 2:52 PM ET), Admin staff: A615 A619 A627 A628 A629 A630 A632. Every switch Off = today.
   Only an approved stop request changes a stop's driver; nothing about money or customers. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as L from "@/lib/staff-extras";

let n = 0;
const mkUser = async (role = "delivery") => (await db.insert(schema.adminUsers).values({ name: `W${++n}`, phone: `+1845555088${n}`, role, active: true } as never).returning())[0];
const mkOrder = async (driver: number | null = null) => (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-08-01", pickupDate: "2027-08-02", subtotalCents: 1000, totalCents: 1000, deliveryDriverId: driver } as never).returning())[0];
const office = { userId: 1, role: "owner" };

describe("staff extras", () => {
  it("all Off by default", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    for (const k of ["staffShiftsOn", "staffTimeOffOn", "staffTrainingOn", "staffSafetyOn", "staffSurveyOn", "staffEventReportOn", "staffPositionsOn"]) expect(d[k], k).toBe(false);
    expect(L.anyStaffExtrasOn(d)).toBe(false);
  });
  it("A615: take an open stop only after approval; trades need a taker; a changed stop refuses", async () => {
    const a = await mkUser();
    const b = await mkUser();
    const o = await mkOrder();
    const wa = { userId: a.id, role: "delivery" };
    const wb = { userId: b.id, role: "delivery" };
    const req = await L.askToTake(o.id, "delivery", wa);
    await expect(L.askToTake(o.id, "delivery", wa)).rejects.toBeInstanceOf(L.StaffExtrasError);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].deliveryDriverId).toBeNull();
    await expect(L.decide(req, true, wb)).rejects.toBeInstanceOf(L.StaffExtrasError);
    await L.decide(req, true, office);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].deliveryDriverId).toBe(a.id);
    await expect(L.offerStop(o.id, "delivery", "", wb)).rejects.toBeInstanceOf(L.StaffExtrasError);
    const offer = await L.offerStop(o.id, "delivery", "Family event", wa);
    await expect(L.decide(offer, true, office)).rejects.toThrow(/Nobody/);
    await expect(L.takeOffer(offer, wa)).rejects.toBeInstanceOf(L.StaffExtrasError);
    await L.takeOffer(offer, wb);
    await L.decide(offer, true, office);
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect([after.deliveryDriverId, after.totalCents, after.status]).toEqual([b.id, 1000, "CONFIRMED"]);
    await expect(L.decide(offer, true, office)).rejects.toBeInstanceOf(L.StaffExtrasError);
  });
  it("A619 time off, A627 training, A628 safety, A629 survey, A630 report, A632 positions", async () => {
    const a = await mkUser();
    const wa = { userId: a.id, role: "delivery" };
    await expect(L.askTimeOff("2027-08-05", "2027-08-01", "", wa)).rejects.toBeInstanceOf(L.StaffExtrasError);
    const t = await L.askTimeOff("2027-08-01", "2027-08-03", "Wedding", wa);
    await L.decide(t, false, office);
    expect((await db.select().from(schema.staffEntries).where(eq(schema.staffEntries.id, t)))[0].status).toBe("declined");
    const st = { staffTrainingList: "Blower Safety | How many stakes at least? | Four\nRead the manual" };
    expect(L.trainingItems(st).length).toBe(2);
    expect(await L.takeTraining("Blower Safety", " four ", st, wa)).toBe(true);
    expect(await L.takeTraining("Blower Safety", "two", st, wa)).toBe(false);
    expect(await L.takeTraining("Read the manual", "", st, wa)).toBe(true);
    await expect(L.addSafety(a.id, "First Aid", "2027-01-01", "2027-08-20", wa)).rejects.toBeInstanceOf(L.StaffExtrasError);
    await L.addSafety(a.id, "First Aid", "2025-08-01", "2027-08-20", office);
    await L.addSafety(a.id, "Driver License", "2025-01-01", "2030-01-01", office);
    expect((await L.safetyDueSoon("2027-08-01")).map((e) => e.data.what)).toEqual(["First Aid"]);
    const o = await mkOrder(a.id);
    await expect(L.addSurvey(o.id, 9, "", office)).rejects.toBeInstanceOf(L.StaffExtrasError);
    await expect(L.addSurvey(o.id + 99999, 5, "", office)).rejects.toThrow("no order with that number"); // Admin deep audit (Dec 4, 2026)
    await L.addSurvey(o.id, 5, "Great", office);
    const other = await mkUser();
    await expect(L.addEventReport(o.id, "Went well", "", { userId: other.id, role: "delivery" })).rejects.toBeInstanceOf(L.StaffExtrasError);
    await L.addEventReport(o.id, "Muddy yard", "1", wa);
    expect((await L.entries("event_report", { orderId: o.id }))[0].data).toMatchObject({ text: "Muddy yard", problem: true });
    const pst = { staffPositions: "Driver\nHelper" };
    await expect(L.setPosition(a.id, "Boss", pst, office)).rejects.toBeInstanceOf(L.StaffExtrasError);
    await L.setPosition(a.id, "Driver", pst, office);
    await L.setPosition(a.id, "Helper", pst, office);
    expect((await L.positionsOf()).get(a.id)).toBe("Helper");
    const acts = new Set((await db.select().from(schema.auditLog)).map((r) => r.action));
    for (const k of ["staff.shift_take", "staff.time_off", "staff.training", "staff.safety", "staff.survey", "staff.event_report", "staff.position", "staff.decide"]) expect(acts.has(k), k).toBe(true);
  });
  it("wired: Team page not found while all Off; Deliveries box returns nothing while all Off", () => {
    expect(readFileSync("src/app/admin/(app)/team/page.tsx", "utf8")).toContain("if (!L.anyStaffExtrasOn(st)) notFound();");
    expect(readFileSync("src/app/admin/deliveries/MyTeamBox.tsx", "utf8")).toContain("if (!shifts && !timeOff && !training.length && !reports) return null;");
  });
});
