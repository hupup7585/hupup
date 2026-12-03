import { beforeAll, describe, expect, it, vi } from "vitest";

/* CR-11: moving an order to other days (Edit Order and the Weather Day move both go through editOrderItems) frees the old
   days only once the new days are reserved, in one locked transaction. A move onto a full day is refused and the order
   keeps its old days; a move onto free days works; a booking over several days is checked on every day it is out. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createOrderWithItems, editOrderItems } from "@/lib/orders";
import { checkBookable } from "@/lib/availability";

let castle = 0;
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const lines = async (id: number) => (await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id))).map((l) => ({ productId: l.productId, qty: l.qty }));

async function book(eventDate: string, pickupDate: string) {
  const r = await createOrderWithItems({ items: [{ productId: castle, qty: 1 }], eventDate, pickupDate, channel: "POS", status: "CONFIRMED" });
  if (!r.ok) throw new Error(`setup: ${JSON.stringify(r)}`);
  return r.orderId;
}
const move = (id: number, eventDate: string, pickupDate: string) => editOrderItems(id, { items: [{ productId: castle, qty: 1 }], eventDate, pickupDate });

beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "CR11 Castles", sortOrder: 1 }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "CR11 Castle", priceCents: 20000, quantity: 1, active: true }).returning())[0].id;
});

describe("CR-11 moving an order to other days", () => {
  it("a move onto a full day is refused and the order keeps its old day; a move onto a free day works", async () => {
    const x = await book("2027-06-15", "2027-06-16");
    const y = await book("2027-06-22", "2027-06-23"); // the only castle is out on the 22nd
    const r = await move(x, "2027-06-22", "2027-06-23");
    expect(r).toMatchObject({ ok: false, reason: "unavailable", free: 0 });
    // the order is exactly where it was: old day, its line, and the old day still taken
    expect(await get(x)).toMatchObject({ eventDate: "2027-06-15", pickupDate: "2027-06-16" });
    expect(await lines(x)).toEqual([{ productId: castle, qty: 1 }]);
    expect(await checkBookable(castle, 1, "2027-06-15", db, "2027-06-16")).toBe(0);
    expect(await get(y)).toMatchObject({ eventDate: "2027-06-22" });

    const ok = await move(x, "2027-06-29", "2027-06-30");
    expect(ok).toEqual({ ok: true, orderId: x });
    expect(await get(x)).toMatchObject({ eventDate: "2027-06-29", pickupDate: "2027-06-30" });
    expect(await lines(x)).toEqual([{ productId: castle, qty: 1 }]);
    // the old day is free again, the new one taken
    expect(await checkBookable(castle, 1, "2027-06-15", db, "2027-06-16")).toBe(1);
    expect(await checkBookable(castle, 1, "2027-06-29", db, "2027-06-30")).toBe(0);
  });

  it("a booking over several days is checked on every day it is out (first, middle and last)", async () => {
    const m = await book("2027-07-06", "2027-07-09"); // out the 6th, 7th and 8th
    const blocker = await book("2027-07-14", "2027-07-15"); // takes the castle on the 14th only
    // new days out 12, 13, 14: the last held day is taken
    expect(await move(m, "2027-07-12", "2027-07-15")).toMatchObject({ ok: false, reason: "unavailable" });
    // new days out 14, 15, 16: the first day is taken
    expect(await move(m, "2027-07-14", "2027-07-17")).toMatchObject({ ok: false, reason: "unavailable" });
    // new days out 13, 14, 15: the middle day is taken
    expect(await move(m, "2027-07-13", "2027-07-16")).toMatchObject({ ok: false, reason: "unavailable" });
    expect(await get(m)).toMatchObject({ eventDate: "2027-07-06", pickupDate: "2027-07-09" });
    expect(await lines(m)).toEqual([{ productId: castle, qty: 1 }]);
    for (const d of ["2027-07-06", "2027-07-07", "2027-07-08"]) expect(await checkBookable(castle, 1, d, db, addOne(d))).toBe(0);
    expect(await get(blocker)).toMatchObject({ eventDate: "2027-07-14" });

    // free days: out 20, 21, 22; every old day is free again
    expect(await move(m, "2027-07-20", "2027-07-23")).toEqual({ ok: true, orderId: m });
    expect(await get(m)).toMatchObject({ eventDate: "2027-07-20", pickupDate: "2027-07-23" });
    for (const d of ["2027-07-06", "2027-07-07", "2027-07-08"]) expect(await checkBookable(castle, 1, d, db, addOne(d))).toBe(1);
    for (const d of ["2027-07-20", "2027-07-21", "2027-07-22"]) expect(await checkBookable(castle, 1, d, db, addOne(d))).toBe(0);
  });

  it("a move overlapping the order's own days is not blocked by its own use (one unit, one day later)", async () => {
    const m = await book("2027-08-03", "2027-08-06"); // out 3, 4, 5
    expect(await move(m, "2027-08-04", "2027-08-07")).toEqual({ ok: true, orderId: m }); // out 4, 5, 6
    expect(await get(m)).toMatchObject({ eventDate: "2027-08-04", pickupDate: "2027-08-07" });
    expect(await checkBookable(castle, 1, "2027-08-03", db, "2027-08-04")).toBe(1);
  });
});

function addOne(d: string) {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}
