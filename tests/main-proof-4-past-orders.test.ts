import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Main proof 4 (Dec 3, 2026), checklist A333 (Complete Rental Appendix A p35, "Record past orders from before the
 * system: enter older events for history"). Switch pastOrderImportOn, Off to start = a past date is refused by the paper
 * order import, as today. On: recorded as a finished (Picked Up) order: no stock held, no units, no price, no payment,
 * nothing sent. Needs the import itself on (outageImportOn) and the Owner, as before.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const sent = vi.hoisted(() => ({ n: 0 }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async () => (sent.n++, { sent: true }),
  sendEmail: async () => (sent.n++, { sent: true }),
  sendOrderText: async () => (sent.n++, { texted: true, emailed: false, message: "" }),
}));
vi.mock("@/lib/order-pricing", async (orig) => ({ ...(await orig<typeof import("@/lib/order-pricing")>()), addressProblem: async () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { getUsage, usedOn } from "@/lib/availability";
import { OUTAGE_MARK, PAST_MARK, outageConfirm, outageDryRun, pastOrderImportOn } from "@/lib/outage-import";

const owner = { userId: null, role: "owner", name: "Abraham" };
const PAST = "10/13/2026"; // a Tuesday before the system
const PAST_ISO = "2026-10-13";
const line = `Chana Past | 845-555-0191 | ${PAST} | Royal Castle | 12 Forest Road, Monroe NY 10950 | Paid $189 cash on paper`;

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-03T17:00:00Z")); // a Thursday afternoon, not Shabbos
});
afterAll(() => vi.useRealTimers());

let castle = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Royal Castle", priceCents: 18999, quantity: 1, active: true }).returning())[0].id;
  await saveSetting("outageImportOn" as never, true as never);
});

describe("A333: past orders from before the system (pastOrderImportOn, Off = today)", () => {
  it("is an Admin switch, Off to start", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).pastOrderImportOn).toBe(false);
    expect(configDef("pastOrderImportOn")).toBeTruthy();
    expect(pastOrderImportOn(SETTING_DEFAULTS as never)).toBe(false);
  });

  it("Off: a past date is refused, as today, and nothing is saved", async () => {
    const r = await outageConfirm(line, owner);
    expect(r.ok && r.lines[0]).toMatchObject({ verdict: "bad", why: "That event date is in the past." });
    expect((await db.select().from(schema.orders).where(eq(schema.orders.eventDate, PAST_ISO))).length).toBe(0);
  });

  it("On: the dry run saves nothing; Confirm records a Picked Up order with the mark, no units, no price, no payment, nothing sent; it holds no stock", async () => {
    await saveSetting("pastOrderImportOn" as never, true as never);
    try {
      const dry = await outageDryRun(line, owner);
      expect(dry.ok && dry.lines[0].verdict).toBe("book");
      expect((await db.select().from(schema.orders).where(eq(schema.orders.eventDate, PAST_ISO))).length).toBe(0);
      const r = await outageConfirm(line, owner);
      expect(r.ok && r.lines[0]).toMatchObject({ verdict: "booked" });
      const [o] = await db.select().from(schema.orders).where(eq(schema.orders.eventDate, PAST_ISO));
      expect(o.status).toBe("PICKED_UP");
      expect(o.paidCents).toBe(0);
      expect(o.totalCents).toBeNull();
      expect(o.notes).toContain(OUTAGE_MARK);
      expect(o.notes).toContain(PAST_MARK);
      expect(o.notes).toContain("Paid $189 cash on paper");
      expect((await db.select().from(schema.unitBookings).where(eq(schema.unitBookings.orderId, o.id))).length).toBe(0);
      const hist = await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, o.id));
      expect(hist.some((h) => h.toStatus === "PICKED_UP" && (h.reason ?? "").includes(PAST_MARK))).toBe(true);
      expect(sent.n).toBe(0);
      expect(usedOn(await getUsage(PAST_ISO, PAST_ISO), castle, PAST_ISO)).toBe(0);
      // pressing Confirm again records nothing twice
      const again = await outageConfirm(line, owner);
      expect(again.ok && again.lines[0].verdict).toBe("bad");
      expect((await db.select().from(schema.orders).where(eq(schema.orders.eventDate, PAST_ISO))).length).toBe(1);
    } finally {
      await saveSetting("pastOrderImportOn" as never, false as never);
    }
  });
});
