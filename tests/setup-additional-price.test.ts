import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Setup pricing (Abraham, Dec 1, 2026, 3:49 PM ET): "$90 for first and $35 for additional." Each service in Admin >
 * Services has an optional "Additional item price" (blank = no extra charge). Setup = the price for the first item plus
 * the additional price for each additional item: 1 item $90, 2 items $125, 3 items $160. New booking, the pay page and
 * Edit Order's Add Service all use it; everything else about Setup is unchanged.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true, emailed: false, message: "" }) }));

import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { setupPriceFor, setupService, setupLabel, applySetupChoice } from "@/lib/setup-addon";
import { addCatalogService, updateCatalogService } from "@/lib/service-catalog";
import { createBookingAction, quoteAction } from "@/app/admin/(app)/pos/actions";
import { addCatalogServiceAction } from "@/app/admin/(app)/orders/[id]/services-actions";
import { listServices } from "@/lib/order-services";
import { taxOn } from "@/lib/pricing";

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T21:00:00Z"));
});
afterAll(() => vi.useRealTimers());

let castle = 0;
let maze = 0;
const DATE = "2026-12-16";
// Kiryas Joel and outside it (Monroe), by the same check as the delivery price (the town rule before a map is loaded)
const ADDRESS = "4 Garfield Road, Kiryas Joel, NY 10950";
const OUTSIDE = "12 Forest Road, Monroe, NY 10950";
const quote = (items: Record<string, number>, address = ADDRESS) => quoteAction({ date: DATE, items, phone: "845-555-0188", address, thuSun: false, setup: true });
const book = (items: Record<string, number>, address = ADDRESS) =>
  createBookingAction({ name: "Sara Klein", email: "", deliveryTime: "", notes: "", termsVia: "phone", amountPaid: "", phone: "845-555-0188", address, date: DATE, items, payment: "later", setup: true } as Parameters<typeof createBookingAction>[0]);
const setupLine = async (orderId: number) => (await listServices(orderId)).filter((s) => s.name === "Setup").map((s) => s.amountCents);

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Royal Castle", priceCents: 18999, quantity: 20, active: true }).returning())[0].id;
  maze = (await db.insert(schema.products).values({ categoryId: c.id, name: "Rainbow Slide", priceCents: 14999, quantity: 20, active: true }).returning())[0].id;
});

describe("the price: first item + each additional item", () => {
  it("1 item $90, 2 items $125, 3 items $160", () => {
    const s = { priceCents: 9000, additionalCents: 3500 };
    expect(setupPriceFor(s, 1)).toBe(9000);
    expect(setupPriceFor(s, 2)).toBe(12500);
    expect(setupPriceFor(s, 3)).toBe(16000);
    expect(setupPriceFor(s, 0)).toBe(9000); // never less than the first-item price
  });
  it("outside Kiryas Joel the first item is $15 more: $105, $140, $175; no extra for additional items", () => {
    const s = { priceCents: 9000, additionalCents: 3500, outsideKjExtraCents: 1500 };
    expect([1, 2, 3].map((n) => setupPriceFor(s, n, false))).toEqual([10500, 14000, 17500]);
    expect([1, 2, 3].map((n) => setupPriceFor(s, n, true))).toEqual([9000, 12500, 16000]);
  });
  it("outside KJ extra blank: the Kiryas Joel price everywhere", () => {
    const s = { priceCents: 9000, additionalCents: 3500, outsideKjExtraCents: null };
    expect([1, 2, 3].map((n) => setupPriceFor(s, n, false))).toEqual([9000, 12500, 16000]);
  });
  it("additional item price blank: the same price for any number of items", () => {
    const s = { priceCents: 9000, additionalCents: null };
    expect([1, 2, 3].map((n) => setupPriceFor(s, n))).toEqual([9000, 9000, 9000]);
  });
});

describe("the migration fills Setup's additional price only while it is empty", () => {
  it("Setup gets $35.00; an Owner's own value and other services are left alone", async () => {
    const [setup] = await db.insert(schema.serviceCatalog).values({ name: "Setup", priceCents: 9000, taxable: true }).returning();
    const [other] = await db.insert(schema.serviceCatalog).values({ name: "Late pickup", priceCents: 4000 }).returning();
    const row = async (id: number) => (await db.select().from(schema.serviceCatalog).where(eq(schema.serviceCatalog.id, id)))[0];
    const parts = readFileSync("drizzle/0117_service_additional_price.sql", "utf8").split("--> statement-breakpoint");
    const update = async () => {
      for (const part of parts.slice(2)) await db.execute(sql.raw(part));
    };
    await update();
    expect((await row(setup.id)).outsideKjExtraCents).toBe(1500); // Setup's outside-KJ extra, $15.00
    expect((await row(other.id)).outsideKjExtraCents).toBeNull();
    expect((await row(setup.id)).additionalPriceCents).toBe(3500);
    expect((await row(other.id)).additionalPriceCents).toBeNull();
    await db.update(schema.serviceCatalog).set({ additionalPriceCents: 4000 }).where(eq(schema.serviceCatalog.id, setup.id));
    await update();
    expect((await row(setup.id)).additionalPriceCents).toBe(4000); // never overwritten
    await db.update(schema.serviceCatalog).set({ additionalPriceCents: 3500 }).where(eq(schema.serviceCatalog.id, setup.id));
    await db.delete(schema.serviceCatalog).where(eq(schema.serviceCatalog.id, other.id));
  });
});

describe("Admin > Services: the Additional item price field", () => {
  it("saved in dollars and cents; blank = no extra charge; a bad amount is refused", async () => {
    const s = await addCatalogService({ name: "Extra slide setup", price: "50", taxable: true, additional: "20" }, null);
    expect(s.additionalPriceCents).toBe(2000);
    const o = await updateCatalogService(s.id, { name: "Extra slide setup", price: "50", taxable: true, active: true, additional: "20", outsideExtra: "10" }, null);
    expect(o.outsideKjExtraCents).toBe(1000);
    expect((await updateCatalogService(s.id, { name: "Extra slide setup", price: "50", taxable: true, active: true, additional: "20", outsideExtra: "" }, null)).outsideKjExtraCents).toBeNull();
    await expect(updateCatalogService(s.id, { name: "Extra slide setup", price: "50", taxable: true, active: true, outsideExtra: "-3" }, null)).rejects.toThrow(/Outside KJ extra/);
    expect((await updateCatalogService(s.id, { name: "Extra slide setup", price: "50", taxable: true, active: true, additional: "" }, null)).additionalPriceCents).toBeNull();
    await expect(updateCatalogService(s.id, { name: "Extra slide setup", price: "50", taxable: true, active: true, additional: "abc" }, null)).rejects.toThrow(/Additional item price/);
    await updateCatalogService(s.id, { name: "Extra slide setup", price: "50", taxable: true, active: false }, null);
    const form = readFileSync("src/app/admin/(app)/services/ServicesList.tsx", "utf8");
    expect(form).toContain('aria-label="Additional item price ($)"');
    expect(form).toContain('aria-label="Outside KJ extra for first item ($)"');
    // the Services page tells the Owner which service drives the Setup boxes
    expect(readFileSync("src/app/admin/(app)/services/page.tsx", "utf8")).toMatch(/data-services-setup-note[\s\S]*offered as a Setup box on New booking and on the customer&rsquo;s pay page/);
  });
});

describe("New booking: Setup priced by the items chosen", () => {
  it("the box and the live total: 1, 2 and 3 items", async () => {
    expect(setupLabel((await setupService())!, 2)).toBe("Setup $125.00");
    for (const [items, cents] of [[{ [castle]: 1 }, 9000], [{ [castle]: 1, [maze]: 1 }, 12500], [{ [castle]: 2, [maze]: 1 }, 16000]] as const) {
      const q = (await quote(items as Record<string, number>))!;
      expect(q.setup).toEqual({ name: "Setup", cents });
      const base = q.subtotalCents + q.deliveryCents!;
      expect(q.taxCents).toBe(taxOn(base + cents, String(q.taxPercent))); // taxed like delivery
    }
  });
  it("outside Kiryas Joel: $105, $140, $175 in the live total and the saved booking; no address yet = the KJ price", async () => {
    for (const [items, cents] of [[{ [castle]: 1 }, 10500], [{ [castle]: 1, [maze]: 1 }, 14000], [{ [castle]: 2, [maze]: 1 }, 17500]] as const) {
      expect((await quote(items as Record<string, number>, OUTSIDE))!.setup).toEqual({ name: "Setup", cents });
    }
    const r = await book({ [castle]: 2, [maze]: 1 }, OUTSIDE);
    expect(await setupLine(r.orderId!)).toEqual([17500]);
    expect((await quote({ [castle]: 1 }, ""))!.setup).toEqual({ name: "Setup", cents: 9000 });
  });
  it("the saved booking: Setup $125.00 for 2 items, $160.00 for 3, in the same total as the live total", async () => {
    const q2 = (await quote({ [castle]: 1, [maze]: 1 }))!;
    const r2 = await book({ [castle]: 1, [maze]: 1 });
    expect(await setupLine(r2.orderId!)).toEqual([12500]);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, r2.orderId!)))[0].totalCents).toBe(q2.totalCents);
    const r3 = await book({ [castle]: 2, [maze]: 1 });
    expect(await setupLine(r3.orderId!)).toEqual([16000]);
  });
});

describe("the pay page and Edit Order use the same price", () => {
  it("pay page: an order with 3 items gets Setup $160.00", async () => {
    const r = await createBookingAction({ name: "Lea Weiss", email: "", deliveryTime: "", notes: "", termsVia: "phone", amountPaid: "", phone: "845-555-0189", address: ADDRESS, date: DATE, items: { [castle]: 3 }, payment: "later" } as Parameters<typeof createBookingAction>[0]);
    await db.update(schema.orders).set({ status: "PENDING_PAYMENT" }).where(eq(schema.orders.id, r.orderId!));
    await applySetupChoice(r.orderId!, true);
    expect(await setupLine(r.orderId!)).toEqual([16000]);
    expect(readFileSync("src/app/pay/[orderId]/page.tsx", "utf8")).toContain('label={setupLabel(setup, setupItems, setupKj, await (await import("@/lib/setup-addon")).setupCentsForOrder(setup, setupDay.order.id, [], setupKj))}'); // Payments decision Y19: the per-category price (blank list = the count price)
  });
  it("pay page outside Kiryas Joel: 2 items = $140.00", async () => {
    const r = await createBookingAction({ name: "Dina Roth", email: "", deliveryTime: "", notes: "", termsVia: "phone", amountPaid: "", phone: "845-555-0191", address: OUTSIDE, date: DATE, items: { [castle]: 2 }, payment: "later" } as Parameters<typeof createBookingAction>[0]);
    await db.update(schema.orders).set({ status: "PENDING_PAYMENT" }).where(eq(schema.orders.id, r.orderId!));
    await applySetupChoice(r.orderId!, true);
    expect(await setupLine(r.orderId!)).toEqual([14000]);
  });
  it("Edit Order outside Kiryas Joel: 3 items = $175.00", async () => {
    const r = await createBookingAction({ name: "Esti Katz", email: "", deliveryTime: "", notes: "", termsVia: "phone", amountPaid: "", phone: "845-555-0192", address: OUTSIDE, date: DATE, items: { [castle]: 3 }, payment: "later" } as Parameters<typeof createBookingAction>[0]);
    expect((await addCatalogServiceAction(r.orderId!, (await setupService())!.id)).ok).toBe(true);
    expect(await setupLine(r.orderId!)).toEqual([17500]);
  });
  it("Edit Order's Add Service: Setup for this order's 2 items is $125.00", async () => {
    const r = await createBookingAction({ name: "Rivka Gold", email: "", deliveryTime: "", notes: "", termsVia: "phone", amountPaid: "", phone: "845-555-0190", address: ADDRESS, date: DATE, items: { [castle]: 1, [maze]: 1 }, payment: "later" } as Parameters<typeof createBookingAction>[0]);
    const svc = (await setupService())!;
    expect((await addCatalogServiceAction(r.orderId!, svc.id)).ok).toBe(true);
    expect(await setupLine(r.orderId!)).toEqual([12500]);
  });
});

describe("Setup service turned Off: no box, and no Setup", () => {
  it("hidden in New booking and the pay page; a booking sent with it ticked is refused", async () => {
    await db.update(schema.serviceCatalog).set({ active: false }).where(eq(schema.serviceCatalog.name, "Setup"));
    expect(await setupService()).toBeNull();
    expect((await quote({ [castle]: 1 }))!.setup).toBeUndefined();
    const r = await book({ [castle]: 1 });
    expect(r.ok).toBe(false);
  });
});
