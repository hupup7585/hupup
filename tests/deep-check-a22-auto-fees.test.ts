import { describe, expect, it, vi } from "vitest";

/* Deep check A-22 (Abraham, Dec 2, 2026, 8:40 PM ET): the added fees marked Every Order or Bookings Between Two Dates
   are connected: with the Owner's switch Automatic Added Fees on, a new booking gets them as service lines, counted in
   the total and the tax. Off (the default) = today: no fee is added. Nothing is ever charged by itself. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { createOrderWithItems } from "@/lib/orders";
import { autoFeesFor, feeStatus, parseFees } from "@/lib/fees-tax";
import { notEditableList } from "@/lib/settings-not-editable";

const FEES = JSON.stringify([
  { id: "f1", name: "Cleaning Fee", on: true, amountCents: 1500, when: "every_order", taxed: true },
  { id: "f2", name: "Holiday Fee", on: true, amountCents: 2500, when: "dates", start: "2031-04-01", end: "2031-04-10", taxed: false },
  { id: "f3", name: "Late Pickup", on: true, amountCents: 3000, when: "manual" },
  { id: "f4", name: "Off Fee", on: false, amountCents: 900, when: "every_order" },
]);

async function book(day: string) {
  const [c] = await db.insert(schema.categories).values({ name: `A22 ${day}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `A22 Castle ${day}`, priceCents: 20000, quantity: 1, active: true }).returning();
  const r = await createOrderWithItems({ items: [{ productId: p.id, qty: 1 }], eventDate: day, channel: "POS", status: "PENDING_PAYMENT" });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return (await db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, r.orderId))).map((s) => [s.name, s.amountCents, s.taxable]);
}

describe("A-22: automatic added fees", () => {
  it("which fees apply on a day", () => {
    const f = parseFees(FEES);
    expect(autoFeesFor(f, "2031-04-05").map((x) => x.name)).toEqual(["Cleaning Fee", "Holiday Fee"]);
    expect(autoFeesFor(f, "2031-04-11").map((x) => x.name)).toEqual(["Cleaning Fee"]);
    expect(feeStatus(f[2], false).connected).toBe(true); // the live label: On the Order Page: Add Service
    expect(feeStatus(f[0], false).connected).toBe(false);
    expect(feeStatus(f[0], true)).toEqual({ connected: true, label: "Added to New Bookings" });
  });
  it("Off (default): a new booking gets no fee, as today", async () => {
    await saveSetting("addedFees" as never, FEES as never);
    expect(await book("2031-04-05")).toEqual([]);
    const waiting = (await notEditableList({ addedFees: FEES, autoFeesOn: false })).filter((l) => l.area === "Fees and Tax").map((l) => l.what);
    expect(waiting).toEqual(['Added fee "Cleaning Fee".', 'Added fee "Holiday Fee".', 'Added fee "Off Fee".']);
  });
  it("On: the fees for that day are added as lines; the manual and the turned-off fee are not", async () => {
    await saveSetting("autoFeesOn" as never, true as never);
    expect(await book("2031-04-07")).toEqual([["Cleaning Fee", 1500, true], ["Holiday Fee", 2500, false]]);
    expect(await book("2031-05-07")).toEqual([["Cleaning Fee", 1500, true]]);
    expect((await notEditableList({ addedFees: FEES, autoFeesOn: true })).filter((l) => l.area === "Fees and Tax")).toEqual([]);
    await saveSetting("autoFeesOn" as never, false as never);
  });
});
