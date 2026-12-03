import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/* CR-17 (spec 18 §19): orders written on paper during an outage are entered once the system is back, through New
   Booking's own booking path. Acceptance: importing three paper orders books two and lists the third as "taken";
   nothing is double-booked. No payment, nothing sent to the customer; Owner only; switch Off = refused. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const sent = vi.hoisted(() => ({ sms: vi.fn(), email: vi.fn(), orderText: vi.fn() }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async (...a: unknown[]) => (sent.sms(...a), { sent: true }),
  sendEmail: async (...a: unknown[]) => (sent.email(...a), { sent: true }),
  sendOrderText: async (...a: unknown[]) => (sent.orderText(...a), { texted: true, emailed: false, message: "" }),
}));
// the map is not reached in tests: every address can be priced, and pricing itself is not what is tested here
vi.mock("@/lib/order-pricing", async (orig) => ({ ...(await orig<typeof import("@/lib/order-pricing")>()), ensurePriced: async () => true, addressProblem: async (a: string | null) => (a && /nowhere/i.test(a) ? "That address is outside every delivery zone." : null) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { OUTAGE_MARK, outageConfirm, outageDryRun, outageImportRefusal, parseItems } from "@/lib/outage-import";

const owner = { userId: null, role: "owner", name: "Abraham" };
const DAY = "12/15/2026"; // a Tuesday
const ISO = "2026-12-15";

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-03T17:00:00Z")); // a Thursday afternoon, not Shabbos
});
afterAll(() => vi.useRealTimers());

let castle = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Royal Castle", priceCents: 18999, quantity: 2, active: true }).returning())[0].id;
});

const three = [
  `Sara Klein | 845-555-0101 | ${DAY} | Royal Castle | 12 Forest Road, Monroe NY 10950 | By 10 AM`,
  `Leah Weiss | 845-555-0102 | ${DAY} | 1 x Royal Castle | 5 Bakertown Road, Monroe NY 10950`,
  `Rivky Gold | 845-555-0103 | ${DAY} | Royal Castle x 1 | 8 Mountain Road, Monroe NY 10950`,
].join("\n");

const ordersOnDay = async () => db.select().from(schema.orders).where(eq(schema.orders.eventDate, ISO));
const castlesBooked = async () =>
  Number(((await db.execute(sql`SELECT COALESCE(SUM(i.qty), 0) AS n FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.event_date = ${ISO} AND i.product_id = ${castle} AND o.status <> 'CANCELLED'`)).rows[0] as { n: number }).n);

describe("CR-17 outage import", () => {
  it("switch Off (the default): the dry run and Confirm are refused and nothing is saved", async () => {
    const dry = await outageDryRun(three, owner);
    expect(dry.ok).toBe(false);
    const conf = await outageConfirm(three, owner);
    expect(conf.ok).toBe(false);
    if (!conf.ok) expect(conf.message).toMatch(/switched off/);
    expect(await ordersOnDay()).toHaveLength(0);
  });

  it("Delivery is refused, even with the switch On", async () => {
    await saveSetting("outageImportOn" as never, true as never, null, "test");
    expect(outageImportRefusal({ outageImportOn: true }, { userId: 9, role: "delivery" })).toMatch(/Only the Owner/);
    const r = await outageConfirm(three, { userId: 9, role: "delivery", name: "Driver" });
    expect(r.ok).toBe(false);
    const d = await outageDryRun(three, { userId: 9, role: "delivery", name: "Driver" });
    expect(d.ok).toBe(false);
    expect(await ordersOnDay()).toHaveLength(0);
  });

  it("three rows for an item with 2 units on the same day: the dry run says book, book, taken, and saves nothing", async () => {
    const r = await outageDryRun(three, owner);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lines.map((l) => l.verdict)).toEqual(["book", "book", "taken"]);
    expect(r.lines[2].why).toMatch(/Taken: Royal Castle has only 0 free on .*Dec.*15/);
    expect(await ordersOnDay()).toHaveLength(0);
    expect(await castlesBooked()).toBe(0);
  });

  it("a bad line is reported with its reason, next to good ones", async () => {
    const r = await outageDryRun([`No Phone | | ${DAY} | Royal Castle | 1 Main Street, Monroe NY`, `Moshe | 845-555-0104 | 13/45/2026 | Royal Castle | 1 Main Street, Monroe NY`, `Moshe | 845-555-0105 | ${DAY} | Purple Dragon | 1 Main Street, Monroe NY`, `Moshe | 845-555-0106 | ${DAY} | Royal Castle | 1 Nowhere Lane`, `just some words`].join("\n"), owner);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lines.map((l) => l.verdict)).toEqual(["bad", "bad", "bad", "bad", "bad"]);
    expect(r.lines[0].why).toMatch(/phone number/);
    expect(r.lines[1].why).toMatch(/isn't a date/);
    expect(r.lines[2].why).toMatch(/No item called "Purple Dragon"/);
    expect(r.lines[3].why).toMatch(/outside every delivery zone/);
    expect(r.lines[4].why).toMatch(/Needs 5 or 6 parts/);
  });

  it("Confirm books 2, the third stays unbooked; never more than the 2 units; no message sent; marked in the note, Status History and audit", async () => {
    const r = await outageConfirm(three, owner);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lines.map((l) => l.verdict)).toEqual(["booked", "booked", "taken"]);
    const orders = await ordersOnDay();
    expect(orders).toHaveLength(2);
    expect(await castlesBooked()).toBe(2);
    for (const o of orders) {
      expect(o.status).toBe("CONFIRMED");
      expect(o.paidCents).toBe(0);
      expect(o.channel).toBe("POS");
      expect(o.notes).toContain(`${OUTAGE_MARK} by Abraham`);
      expect(o.createdByName).toBe("Abraham");
    }
    expect(orders.find((o) => o.notes?.includes("Paper note: By 10 AM"))).toBeTruthy();
    // the third customer has no order
    const [rivky] = await db.select().from(schema.customers).where(eq(schema.customers.phone, "+18455550103"));
    expect(rivky).toBeUndefined();
    // nothing sent to anyone, nothing logged as sent
    expect(sent.sms).not.toHaveBeenCalled();
    expect(sent.email).not.toHaveBeenCalled();
    expect(sent.orderText).not.toHaveBeenCalled();
    expect(await db.select().from(schema.messages)).toHaveLength(0);
    // Status History and audit
    const ids = orders.map((o) => o.id);
    const hist = await db.select().from(schema.orderStatusHistory).where(inArray(schema.orderStatusHistory.orderId, ids));
    for (const id of ids) expect(hist.some((h) => h.orderId === id && h.toStatus === "CONFIRMED" && h.reason?.startsWith(`${OUTAGE_MARK} by Abraham`))).toBe(true);
    const audit = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.outage_import"), inArray(schema.auditLog.entityId, ids.map(String))));
    expect(audit).toHaveLength(2);
  });

  it("pressing Confirm again books nothing twice: the two are already entered, the third is still taken", async () => {
    const r = await outageConfirm(three, owner);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lines.map((l) => l.verdict)).toEqual(["bad", "bad", "taken"]);
    expect(r.lines[0].why).toMatch(/Already entered from paper as order #/);
    expect(await ordersOnDay()).toHaveLength(2);
    expect(await castlesBooked()).toBe(2);
  });

  it("items: a quantity first or last, names as in the Catalog, a name that starts with a number", () => {
    const prods = [
      { id: 1, name: "Royal Castle", active: true },
      { id: 2, name: "6 Laser Guns", active: true },
      { id: 3, name: "Old Slide", active: false },
    ];
    expect(parseItems("2 x royal castle; 6 Laser Guns, Royal Castle x 1", prods)).toEqual({ items: [{ productId: 1, qty: 3, name: "Royal Castle" }, { productId: 2, qty: 1, name: "6 Laser Guns" }] });
    expect(parseItems("2 6 Laser Guns", prods)).toEqual({ items: [{ productId: 2, qty: 2, name: "6 Laser Guns" }] });
    expect(parseItems("Old Slide", prods)).toEqual({ problem: '"Old Slide" is turned off in the Catalog.' });
    expect(parseItems("1.5 x Royal Castle", prods)).toHaveProperty("problem");
  });
});
