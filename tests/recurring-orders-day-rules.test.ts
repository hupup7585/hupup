import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check (Abraham, Dec 3, 2026, 4:25 PM ET): Repeat Orders get New Booking's day rules. No booking on Shabbos or
   Yom Tov; Erev Shabbos and Erev Yom Tov close by chatzos; closed days are skipped with the reason, not "not free";
   refused while booking is locked; the action needs a staff login. Test data only, in memory. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { createOrderWithItems } from "@/lib/orders";
import { deliveryStartMinutes, repeatOrder } from "@/lib/recurring-orders";

const ON = { ...(SETTING_DEFAULTS as unknown as Record<string, unknown>), recurringOrdersOn: true };
const WEEKDAY = new Date("2027-12-01T15:00:00Z"); // a Wednesday afternoon: booking open
const hours = (n: number) => new Date(Date.now() + n * 3_600_000);
let item = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Repeat Cat", active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Repeat Castle", priceCents: 30000, quantity: 3, active: true }).returning();
  item = p.id;
});
const source = async (eventDate: string, deliveryTime: string | null) => {
  const r = await createOrderWithItems({ items: [{ productId: item, qty: 1 }], eventDate, channel: "POS", status: "CONFIRMED", deliveryTime, customer: { name: "Weekly Camp", phone: "+18455550961", address: "3 Camp Road, Monroe" } });
  if (!r.ok) throw new Error("not booked");
  return r.orderId;
};

describe("Repeat Orders day rules", () => {
  it("delivery start times", () => {
    expect([deliveryStartMinutes(null), deliveryStartMinutes("9–12"), deliveryStartMinutes("2:30 PM"), deliveryStartMinutes("14:00"), deliveryStartMinutes("1-4"), deliveryStartMinutes("12 PM")]).toEqual([540, 540, 870, 840, 780, 720]);
  });
  it("Off: refused", async () => {
    const id = await source("2027-12-06", null);
    expect((await repeatOrder(id, ["2027-12-13"], hours(48), null, { now: WEEKDAY, settings: SETTING_DEFAULTS as never })).ok).toBe(false);
  });
  it("a Saturday, a Yom Tov and an Erev Shabbos delivery after chatzos are skipped with the reason; Sunday to Friday morning are made", async () => {
    const id = await source("2027-12-06", "2:00 PM"); // a Monday, delivery 2 PM
    const r = await repeatOrder(id, ["2027-12-11", "2028-04-11", "2027-12-10", "2027-12-12", "2027-12-14"], hours(48), 1, { now: WEEKDAY, settings: ON });
    expect(r.made.map((m) => m.date)).toEqual(["2027-12-12", "2027-12-14"]);
    const why = Object.fromEntries(r.skipped.map((s) => [s.date, s.reason]));
    expect(why["2027-12-11"]).toMatch(/^closed: Shabbos/);
    expect(why["2028-04-11"]).toMatch(/^closed: /);
    expect(why["2028-04-11"]).not.toMatch(/not free/);
    expect(why["2027-12-10"]).toMatch(/Erev Shabbos.*this delivery is later/);
    expect(r.taken).toEqual([]);
    expect(r.message).toContain("2 repeats held; skipped: 2027-12-10 (closed: Erev Shabbos");
    expect(r.message).toContain("2028-04-11 (closed: Pesach I)");
    expect(r.message).not.toMatch(/Shabbes/);
    for (const m of r.made) {
      const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, m.orderId));
      expect([o.status, o.paidCents]).toEqual(["ON_HOLD", 0]);
    }
  });
  it("an Erev Shabbos morning delivery is made; a date with no stock is skipped as not free", async () => {
    const id = await source("2027-11-29", "9–12");
    const r = await repeatOrder(id, ["2027-12-03"], hours(48), null, { now: WEEKDAY, settings: ON });
    expect(r.made.map((m) => m.date)).toEqual(["2027-12-03"]);
    for (let i = 0; i < 3; i++) await createOrderWithItems({ items: [{ productId: item, qty: 1 }], eventDate: "2027-12-21", channel: "PHONE", status: "CONFIRMED" });
    const full = await repeatOrder(id, ["2027-12-21"], hours(48), null, { now: WEEKDAY, settings: ON });
    expect(full.skipped).toEqual([{ date: "2027-12-21", reason: "not free" }]);
  });
  it("refused while booking is closed for Shabbos right now", async () => {
    const id = await source("2027-12-06", null);
    const r = await repeatOrder(id, ["2027-12-13"], hours(48), null, { now: new Date("2027-12-11T17:00:00Z"), settings: ON });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/^Booking is closed on Shabbos/);
    expect(r.made).toEqual([]);
  });
  it("the action needs a staff login (Owner or Secretary) and the box is behind the switch", () => {
    const a = readFileSync("src/app/admin/(app)/orders/[id]/repeat-actions.ts", "utf8");
    expect(a).toContain('await requireStaff(["owner", "secretary"])');
    expect(a.indexOf("requireStaff(")).toBeLessThan(a.indexOf("repeatOrder("));
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain('if (st.recurringOrdersOn !== true && st.recurringOrdersOn !== "true") return null');
  });
});
