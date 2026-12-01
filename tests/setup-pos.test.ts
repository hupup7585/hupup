import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Setup on Admin New booking (Abraham, Dec 1, 2026, 1:45 PM ET, via Hark: /admin/pos first). A box with the Owner's
 * Setup service name and price from Admin > Services (hidden without one). Ticked: the live total shows the Setup line
 * and its sales tax; the saved booking gets Setup as an order service before pricing, so the card page, the payment
 * link, cash taken now, the invoice and the order page all carry it.
 */
const h = vi.hoisted(() => ({ texts: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendOrderText: async (x: { body?: string }) => (h.texts.push(String(x?.body ?? "")), { texted: true, emailed: false, message: "" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createBookingAction, quoteAction } from "@/app/admin/(app)/pos/actions";
import { listServices } from "@/lib/order-services";
import { taxOn } from "@/lib/pricing";
import { docFromBooking, docDetail } from "@/lib/invoices";
import { getOrderWithItems } from "@/lib/orders";
import { businessOrderEmail } from "@/lib/order-email";

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T17:00:00Z"));
});
afterAll(() => vi.useRealTimers());

let castle = 0;
const DATE = "2026-12-16"; // a Wednesday
const ADDRESS = "12 Forest Road, Monroe, NY 10950";
const base = { name: "Sara Klein", email: "", deliveryTime: "", notes: "", termsVia: "phone", amountPaid: "", phone: "845-555-0177", address: ADDRESS, date: DATE };
const q = (setup: boolean) => quoteAction({ date: DATE, items: { [castle]: 1 }, phone: "845-555-0177", address: ADDRESS, thuSun: false, setup });
const book = (o: Partial<Parameters<typeof createBookingAction>[0]> = {}) => createBookingAction({ ...base, items: { [castle]: 1 }, payment: "later", ...o } as Parameters<typeof createBookingAction>[0]);
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_PAYMENTSITE_NAME = "hupupattractions";
  process.env.AUTH_SECRET ??= "test-secret-for-pay-links";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Royal Castle", priceCents: 18999, quantity: 9, active: true }).returning())[0].id;
});

describe("no Setup service with a price: no box, and no Setup on a booking", () => {
  it("the page offers the box only with a Setup service, on new bookings (not when editing)", () => {
    const src = readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8");
    expect(src).toContain('setup={editing ? null : await (async () => { const m = await import("@/lib/setup-addon"); const s = await m.setupService(); return s ? { name: s.name, firstCents: s.priceCents, additionalCents: s.additionalCents } : null; })()}');
    expect(readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8")).toContain("{props.setup && (");
  });
  it("a booking sent with Setup ticked is refused, nothing saved", async () => {
    expect((await q(true))!.setup).toBeUndefined();
    const before = (await db.select().from(schema.orders)).length;
    const r = await book({ setup: true });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Setup has no price/);
    expect((await db.select().from(schema.orders)).length).toBe(before);
  });
});

describe("with the Owner's Setup service ($50.00, taxable)", () => {
  beforeAll(async () => {
    await db.insert(schema.serviceCatalog).values({ name: "Setup", priceCents: 5000, taxable: true });
  });

  it("the live total: + $50.00 and its sales tax (taxed with rentals and delivery); off = unchanged", async () => {
    const off = (await q(false))!;
    const on = (await q(true))!;
    expect(off.totalCents).not.toBeNull();
    expect(on.setup).toEqual({ name: "Setup", cents: 5000 });
    const baseAmt = off.subtotalCents + off.deliveryCents!;
    const pct = String(off.taxPercent);
    expect(on.taxCents).toBe(taxOn(baseAmt + 5000, pct));
    expect(on.totalCents).toBe(baseAmt + 5000 + taxOn(baseAmt + 5000, pct));
  });

  it("pay later: the saved booking has Setup as its own line and the same total as the live total", async () => {
    const on = (await q(true))!;
    const r = await book({ setup: true });
    expect(r.ok).toBe(true);
    const o = await order(r.orderId!);
    expect(o.totalCents).toBe(on.totalCents);
    expect((await listServices(r.orderId!)).map((s) => [s.name, s.amountCents, s.taxable])).toEqual([["Setup", 5000, true]]);
    // the Admin order page (Services panel, Edit Order) lists it; the invoice and the order email carry it
    const full = (await getOrderWithItems(r.orderId!))!;
    expect(full.services.map((s) => s.name)).toEqual(["Setup"]);
    expect(businessOrderEmail(full, full.order.totalCents!).text).toContain("Setup");
    const doc = await docFromBooking(r.orderId!, "invoice", 1);
    const d = (await docDetail(doc.id))!;
    expect(d.lines.map((l) => [l.description, l.unitCents])).toContainEqual(["Setup", 5000]);
    expect(d.doc.amountCents).toBe(o.totalCents);
  });

  it("without the box ticked: no Setup line", async () => {
    const r = await book();
    expect(await listServices(r.orderId!)).toEqual([]);
    expect((await order(r.orderId!)).totalCents).toBe((await q(false))!.totalCents);
  });

  it("credit card: the card page charges the total with Setup", async () => {
    const r = await book({ setup: true, payment: "card", billing: { choice: "delivery" } as never });
    expect(r.ok).toBe(true);
    const o = await order(r.orderId!);
    expect((r as { cardCents?: number }).cardCents).toBe(o.totalCents);
    expect(new URL((r as { cardUrl?: string }).cardUrl!).searchParams.get("xAmount")).toBe((o.totalCents! / 100).toFixed(2));
  });

  it("payment link: the text has the total with Setup", async () => {
    h.texts.length = 0;
    const r = await book({ setup: true, payment: "link" });
    expect(r.ok).toBe(true);
    const o = await order(r.orderId!);
    expect(h.texts.join(" ")).toContain(`$${(o.totalCents! / 100).toFixed(2)}`);
  });

  it("cash for the full total with Setup: paid in full and confirmed", async () => {
    const total = (await q(true))!.totalCents!;
    const r = await book({ setup: true, payment: "cash", amountPaid: (total / 100).toFixed(2) });
    expect(r.ok).toBe(true);
    const o = await order(r.orderId!);
    expect(o.totalCents).toBe(total);
    expect(o.paidCents).toBe(total);
    expect(o.status).toBe("CONFIRMED");
  });

  it("a price change in Admin shows in New booking at once", async () => {
    await db.update(schema.serviceCatalog).set({ priceCents: 7500 }).where(eq(schema.serviceCatalog.name, "Setup"));
    expect((await q(true))!.setup).toEqual({ name: "Setup", cents: 7500 });
    const r = await book({ setup: true });
    expect((await listServices(r.orderId!)).map((s) => s.amountCents)).toEqual([7500]);
  });
});
