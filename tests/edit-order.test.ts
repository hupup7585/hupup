import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Edit order (Abraham, Nov 30, 2026, 10:05 PM ET): an "Edit Order" button on every order opens New booking's first page
   filled in with the order; saving changes THIS order (same number), checks the stock without the order's own units,
   reprices it, and only asks for the difference: added items are charged (with their tax / delivery change) never the
   whole total again; a lower total is never refunded by itself (the refund question is shown). Every edit is in the
   order's history and the audit log. */
const who = vi.hoisted(() => ({ role: "owner" as string }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: who.role, name: who.role === "owner" ? "Owner" : "Secretary" }), requireStaff: async () => ({ userId: null, role: who.role, name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async (address: string | null) => (!address ? { ok: false, reason: "no_address" } : /monroe/i.test(address) ? { ok: true, zone: "Monroe", feeCents: 1500, kind: "area" } : { ok: false, reason: "outside" }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createOrderWithItems, markPaid, orderNumber } from "@/lib/orders";
import { ensurePriced } from "@/lib/order-pricing";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { canEditOrder, editPrefill } from "@/lib/edit-order";
import { balanceDueCents } from "@/lib/balance-due";
import { recordPaymentAction, sendPayLinkAction } from "@/app/admin/(app)/orders/actions";
import { editOrderAction } from "@/app/admin/(app)/pos/edit-actions";

const ADDRESS = "12 Forest Road, Monroe, NY 10950";
const DAY = "2027-06-15"; // a Tuesday, open
const OTHER_DAY = "2027-06-22"; // the next Tuesday
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
let castle = 0;
let slide = 0;
let n = 0;

beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret-that-is-long-enough-123"; // the signed payment link
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Edit Test Castles", sortOrder: 1 }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Edit Castle", priceCents: 20000, quantity: 1, active: true }).returning())[0].id;
  slide = (await db.insert(schema.products).values({ categoryId: c.id, name: "Edit Slide", priceCents: 10000, quantity: 3, active: true }).returning())[0].id;
});

/** A test booking: one castle on DAY, priced, paid in full by card (Sola). */
async function paidBooking(items: { productId: number; qty: number }[] = [{ productId: castle, qty: 1 }], day = DAY) {
  n++;
  const r = await createOrderWithItems({ items, eventDate: day, channel: "POS", status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() + 3600_000), customer: { name: "Edit Test", phone: `+1845555${String(6000 + n)}`, address: ADDRESS } });
  if (!r.ok) throw new Error(`setup: ${JSON.stringify(r)}`);
  expect(await ensurePriced(r.orderId)).toBe(true);
  const o = await get(r.orderId);
  await markPaid(o.id, o.totalCents!, "sola", `ED${n}0001`);
  expect((await get(o.id)).status).toBe("CONFIRMED");
  return o.id;
}
const input = async (id: number, change: Partial<Parameters<typeof editOrderAction>[1]> = {}) => {
  const p = (await editPrefill(id))!;
  return { date: p.date, items: p.items, ...p.form, thuSun: p.thuSun, ...change };
};

describe("Edit Order", () => {
  it("adding an item asks only for the difference (the item and its tax), same order number, nothing charged by itself", async () => {
    const id = await paidBooking();
    const before = await get(id);
    const r = await editOrderAction(id, await input(id, { items: { [castle]: 1, [slide]: 1 } }));
    expect(r.ok).toBe(true);
    expect(r.orderId).toBe(id);
    // Q23 (Dec 1, 2026, 11:46 PM ET): added items on a paid booking: a new payment link for the added amount is sent
    // (this test customer has no text consent and no email, so the reason it was not sent is shown)
    expect(r.message).toBe(`Saved order number ${orderNumber(id)}. No new payment link sent: No text consent; call or email.`);
    const after = await get(id);
    expect(after.totalCents! - before.totalCents!).toBeGreaterThan(10000); // the slide plus its sales tax
    expect(r.chargeCents).toBe(after.totalCents! - before.totalCents!);
    expect(r.chargeCents).toBeLessThan(after.totalCents!); // never the whole total again
    expect(after.paidCents).toBe(before.paidCents); // nothing charged by itself
    expect((await db.select().from(schema.orders)).filter((o) => o.customerId === before.customerId)).toHaveLength(1); // no new order
    const lines = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id));
    expect(lines.map((l) => [l.productId, l.qty]).sort()).toEqual([[castle, 1], [slide, 1]].sort());
  });

  it("an edit with no money change (notes only) asks for nothing", async () => {
    const id = await paidBooking([{ productId: slide, qty: 1 }]);
    const before = await get(id);
    const r = await editOrderAction(id, await input(id, { notes: "Back door, ring twice." }));
    expect(r).toMatchObject({ ok: true, chargeCents: 0, refundCents: 0 });
    const after = await get(id);
    expect([after.totalCents, after.paidCents, after.notes]).toEqual([before.totalCents, before.paidCents, "Back door, ring twice."]);
  });

  it("the order's own units never block it (the only castle, kept on the same day)", async () => {
    const id = await paidBooking([{ productId: castle, qty: 1 }], "2027-06-29");
    const r = await editOrderAction(id, await input(id, { notes: "Same castle." }));
    expect(r.ok).toBe(true);
  });

  it("removing an item: no refund by itself, the refund question is shown", async () => {
    const id = await paidBooking([{ productId: slide, qty: 2 }], "2027-07-06");
    const before = await get(id);
    const r = await editOrderAction(id, await input(id, { items: { [slide]: 1 } }));
    expect(r.ok).toBe(true);
    const after = await get(id);
    expect(r.chargeCents).toBe(0);
    expect(r.refundCents).toBe(before.totalCents! - after.totalCents!);
    expect(r.refundQuestion).toBe(`Refund $${(r.refundCents! / 100).toFixed(2)} to the card on file? This cannot be undone.`);
    expect(after.refundedCents).toBe(0);
    expect(await db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.orderId, id))).toHaveLength(0);
  });

  it("a stock conflict is blocked and the order stays exactly as it was", async () => {
    await paidBooking([{ productId: castle, qty: 1 }], OTHER_DAY); // the only castle is taken on OTHER_DAY
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-07-13");
    const before = await get(id);
    const r = await editOrderAction(id, await input(id, { date: OTHER_DAY, items: { [castle]: 1 } }));
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/^Not saved\. Not enough units available/);
    const after = await get(id);
    expect([after.eventDate, after.totalCents]).toEqual([before.eventDate, before.totalCents]);
    const lines = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id));
    expect(lines.map((l) => [l.productId, l.qty])).toEqual([[slide, 1]]);
  });

  it("every edit is in the order's history and the audit log (who, what changed, amount due)", async () => {
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-07-20");
    await editOrderAction(id, await input(id, { items: { [slide]: 2 } }));
    const hist = await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, id));
    const line = hist.find((h) => h.reason?.startsWith("Order edited by Owner:"));
    expect(line?.reason).toMatch(/Edit Slide 1 → 2/);
    expect(line?.reason).toMatch(/due for the added items/);
    const log = (await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, String(id)))).find((l) => l.action === "order.edited");
    expect((log?.after as { chargeCents: number }).chargeCents).toBeGreaterThan(0);
  });

  it("who may edit: Owner and Secretary; any order except a cancelled one (Nov 30, 10:35 PM ET)", async () => {
    expect(canEditOrder("owner", "CONFIRMED")).toBe(true);
    expect(canEditOrder("secretary", "PENDING_PAYMENT")).toBe(true);
    expect(canEditOrder("delivery", "CONFIRMED")).toBe(false);
    // decided item A28: Owner Only (Off by default) leaves the Owner alone with Edit Order
    expect(canEditOrder("secretary", "CONFIRMED", { editOrderOwnerOnly: false })).toBe(true);
    expect(canEditOrder("secretary", "CONFIRMED", { editOrderOwnerOnly: true })).toBe(false);
    expect(canEditOrder("owner", "CONFIRMED", { editOrderOwnerOnly: true })).toBe(true);
    expect(canEditOrder("owner", "CANCELLED")).toBe(false);
    expect(canEditOrder("owner", "HOLD")).toBe(false); // a phone cart still being built (deep audit, Dec 1)
    for (const s of ["DELIVERED", "PICKED_UP"]) expect(canEditOrder("owner", s)).toBe(true);
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-07-27");
    await db.update(schema.orders).set({ status: "CANCELLED" }).where(eq(schema.orders.id, id));
    expect((await editOrderAction(id, await input(id))).ok).toBe(false);
    who.role = "secretary";
    const id2 = await paidBooking([{ productId: slide, qty: 1 }], "2027-08-03");
    expect((await editOrderAction(id2, await input(id2, { notes: "By the Secretary" }))).ok).toBe(true);
    who.role = "owner";
  });
});

describe("Edit Order button and page", () => {
  it("the order page shows Edit Order (Title Case) to Owner and Secretary only on editable orders, opening New booking", () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain("canEditOrder(staff.role, o.status, ");
    expect(page).toContain(">Edit Order</Link>");
    expect(page).toContain("/admin/pos?edit=${o.id}");
    const pos = readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8");
    expect(pos).toContain("editPrefill(");
  });
});

describe("Edit Order on Shabbos", () => {
  it("is refused like a new booking while booking is closed", async () => {
    const clock = await import("@/lib/clock");
    const spy = vi.spyOn(clock, "calendarNow").mockReturnValue(new Date("2026-12-05T17:00:00Z")); // Saturday noon ET
    const r = await editOrderAction(1, { date: DAY, items: {}, name: "x", phone: "", email: "", address: "", deliveryTime: "", notes: "" });
    spy.mockRestore();
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/^Booking is closed on Shabbos\. It opens again after Shabbos\.$/);
  });
});

describe("Add items to an existing order (Abraham, Nov 30, 2026, 10:35 PM ET)", () => {
  it("adding an item to a paid order: balance due is exactly the difference; nothing is charged by itself", async () => {
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-08-10");
    const before = await get(id);
    expect(balanceDueCents(before)).toBe(0);
    const r = await editOrderAction(id, await input(id, { items: { [slide]: 2 } }));
    expect(r.ok).toBe(true);
    const after = await get(id);
    expect(balanceDueCents(after)).toBe(after.totalCents! - before.totalCents!);
    expect(r.chargeCents).toBe(balanceDueCents(after));
    expect(after.paidCents).toBe(before.paidCents);
    // Q23: the new payment link for the added amount: waiting for that payment, with no end time (keeps its items)
    expect([after.status, after.holdExpiresAt]).toEqual(["PENDING_PAYMENT", null]);
  });

  it("paying the difference by the payment link: the order is Paid in full by itself, each payment on its own line", async () => {
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-08-17");
    await editOrderAction(id, await input(id, { items: { [slide]: 2 } }));
    const due = balanceDueCents(await get(id));
    expect(due).toBeGreaterThan(0);
    await sendPayLinkAction(id); // a booked order already paid: waiting for the difference, with no end time
    const waiting = await get(id);
    expect([waiting.status, waiting.holdExpiresAt]).toEqual(["PENDING_PAYMENT", null]);
    // the customer pays the difference on the payment page (Sola's notice records it)
    await markPaid(id, due, "sola", `ED-LINK-${id}`);
    const paid = await get(id);
    expect([paid.status, balanceDueCents(paid)]).toEqual(["CONFIRMED", 0]);
    const pays = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id));
    expect(pays.filter((p) => p.kind === "income").map((p) => p.amountCents)).toEqual([paid.paidCents - due, due]);
    expect(pays.find((p) => p.amountCents === due)?.ref).toBe(`ED-LINK-${id}`);
  });

  it("a delivered order can only get more items: adding works (stock checked), lowering or moving it is refused", async () => {
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-08-24");
    await db.update(schema.orders).set({ status: "DELIVERED" }).where(eq(schema.orders.id, id));
    expect((await editOrderAction(id, await input(id, { items: {} }))).message).toMatch(/items can only be added/);
    const moved = await editOrderAction(id, await input(id, { date: "2027-08-31", items: { [slide]: 2 } }));
    expect(moved.ok).toBe(true);
    const after = await get(id);
    expect([after.eventDate, after.status]).toEqual(["2027-08-24", "DELIVERED"]); // the date stays
    expect(balanceDueCents(after)).toBeGreaterThan(0);
  });

  it("adding an item that is out of stock on the order's dates is blocked with a clear message", async () => {
    const day = "2027-09-07";
    await paidBooking([{ productId: castle, qty: 1 }], day); // the only castle
    const id = await paidBooking([{ productId: slide, qty: 1 }], day);
    const r = await editOrderAction(id, await input(id, { items: { [slide]: 1, [castle]: 1 } }));
    expect(r).toMatchObject({ ok: false });
    expect(r.message).toMatch(/^Not saved\. Not enough units available for .* The order was not changed\.$/);
    expect((await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id))).map((l) => l.productId)).toEqual([slide]);
  });

  it("the difference can be recorded as Zelle", async () => {
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-09-14");
    await editOrderAction(id, await input(id, { items: { [slide]: 2 } }));
    const due = balanceDueCents(await get(id));
    expect(await recordPaymentAction(id, (due / 100).toFixed(2), "zelle")).toEqual({ ok: true, message: "Payment recorded" });
    const o = await get(id);
    expect([balanceDueCents(o), o.paymentMethod]).toEqual([0, "zelle"]);
  });

  it("the order page shows Paid in full and the payment list; Record offers Zelle", async () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain("data-paid-in-full>Paid in full</div>");
    expect(page).toContain("data-payments");
    // item 59 (Dec 2, 2026): the methods come from General settings > Payment Methods; Zelle is on it from the start
    expect(readFileSync("src/app/admin/(app)/orders/[id]/OrderActions.tsx", "utf8")).toContain('{ value: "zelle", label: "Zelle" }');
    const { parseMethods, recordOptions } = await import("@/lib/payment-methods");
    expect(recordOptions(parseMethods(""))).toContainEqual({ value: "zelle", label: "Zelle" });
  });
});

describe("Services on an existing order and the Services list (Abraham, Nov 30, 2026, 10:37 / 10:38 PM ET)", () => {
  it("the Owner's Services list: add, change the price, turn off; only services that are on are offered", async () => {
    const { addCatalogService, listCatalog, updateCatalogService } = await import("@/lib/service-catalog");
    const setup = await addCatalogService({ name: "Setup", price: "50.00", taxable: true }, null);
    const gen = await addCatalogService({ name: "Generator", price: "40", taxable: false }, null);
    await expect(addCatalogService({ name: "setup", price: "10", taxable: true }, null)).rejects.toThrow(/already on the list/);
    await expect(addCatalogService({ name: "Free thing", price: "0", taxable: true }, null)).rejects.toThrow(/more than/);
    await updateCatalogService(gen.id, { name: "Generator", price: "45.00", taxable: false, active: false }, null);
    const on = await listCatalog({ activeOnly: true });
    expect(on.map((c) => [c.name, c.priceCents])).toEqual([["Setup", 5000]]);
    expect((await listCatalog()).find((c) => c.id === gen.id)).toMatchObject({ priceCents: 4500, active: false });
    expect(setup.taxable).toBe(true);
  });

  it("adding Setup to a paid order: balance due is Setup's price plus its tax; paying by the link: Paid in full by itself", async () => {
    const { listCatalog } = await import("@/lib/service-catalog");
    const { addCatalogServiceAction } = await import("@/app/admin/(app)/orders/[id]/services-actions");
    const setup = (await listCatalog({ activeOnly: true })).find((c) => c.name === "Setup")!;
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-09-21");
    const before = await get(id);
    expect(await addCatalogServiceAction(id, setup.id)).toEqual({ ok: true, message: "Setup added. The total and sales tax are updated." });
    const after = await get(id);
    const due = balanceDueCents(after);
    const rate = Number(after.taxPercent);
    expect(due).toBe(after.totalCents! - before.totalCents!);
    expect(Math.abs(due - (5000 + Math.round(5000 * rate) / 100))).toBeLessThanOrEqual(1); // Setup + its tax (one tax line, to the cent)
    const hist = await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, id));
    expect(hist.some((h) => h.reason === "Service added: Setup $50.00 (taxable) by Owner")).toBe(true);
    await sendPayLinkAction(id);
    await markPaid(id, due, "sola", `SVC-LINK-${id}`);
    const paid = await get(id);
    expect([paid.status, balanceDueCents(paid)]).toEqual(["CONFIRMED", 0]);
  });

  it("removing a paid service lowers the total and asks the refund question (nothing refunded by itself)", async () => {
    const { listCatalog } = await import("@/lib/service-catalog");
    const { addCatalogServiceAction, removeServiceAction } = await import("@/app/admin/(app)/orders/[id]/services-actions");
    const { listServices } = await import("@/lib/order-services");
    const setup = (await listCatalog({ activeOnly: true })).find((c) => c.name === "Setup")!;
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-09-28");
    await addCatalogServiceAction(id, setup.id);
    await markPaid(id, balanceDueCents(await get(id)), "sola", `SVC-PAY-${id}`);
    const paidTotal = (await get(id)).totalCents!;
    const [svc] = await listServices(id);
    expect(svc.lockedAt).not.toBeNull(); // paid for
    const r = await removeServiceAction(id, svc.id);
    expect(r.ok).toBe(true);
    const after = await get(id);
    expect(r.refundCents).toBe(paidTotal - after.totalCents!);
    expect(r.refundQuestion).toBe(`Refund $${(r.refundQuestionCents! / 100).toFixed(2)} to the card on file? This cannot be undone.`);
    expect(after.refundedCents).toBe(0);
    const hist = await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, id));
    expect(hist.some((h) => h.reason === "Service removed: Setup $50.00 by Owner")).toBe(true);
  });

  it("the Services page is Owner only, in the menu, and Edit Order shows Add Service", () => {
    expect(readFileSync("src/app/admin/(app)/services/page.tsx", "utf8")).toContain("await requireOwner(");
    expect(readFileSync("src/components/Sidebar.tsx", "utf8")).toContain('["/admin/services", Wrench, "Services", O]');
    expect(readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8")).toContain("data-edit-services");
    expect(readFileSync("src/app/admin/(app)/orders/[id]/ServicesPanel.tsx", "utf8")).toContain('aria-label="Add Service"');
  });
});

describe("Admin deep audit (Dec 1, 2026): a paid booking waiting for the added items' difference stays on Deliveries", () => {
  it("after a payment link for the difference it still shows to drivers and can be marked delivered; an unpaid hold never shows", async () => {
    const { toDeliver, onDeliveries } = await import("@/lib/delivery-stops");
    const { markDoneAction } = await import("@/app/admin/deliveries/actions");
    const { todayISO } = await import("@/lib/dates");
    const id = await paidBooking([{ productId: slide, qty: 1 }], todayISO());
    await editOrderAction(id, await input(id, { items: { [slide]: 2 } }));
    await sendPayLinkAction(id);
    const o = await get(id);
    expect([o.status, o.holdExpiresAt]).toEqual(["PENDING_PAYMENT", null]);
    expect([toDeliver(o), onDeliveries(o)]).toEqual([true, true]); // before the fix: off the Deliveries screen
    expect(readFileSync("src/app/admin/deliveries/page.tsx", "utf8")).toContain('and(eq(schema.orders.status, "PENDING_PAYMENT"), gt(schema.orders.paidCents, 0), isNull(schema.orders.holdExpiresAt))');
    expect((await markDoneAction(id, "delivery")).ok).toBe(true);
    expect((await get(id)).status).toBe("DELIVERED");
    // an unpaid payment-link hold is never a stop
    expect(toDeliver({ status: "PENDING_PAYMENT", paidCents: 0, holdExpiresAt: new Date() })).toBe(false);
    expect(toDeliver({ status: "PENDING_PAYMENT", paidCents: 500, holdExpiresAt: new Date() })).toBe(false);
  });
});


describe("Admin deep audit (Dec 1, 2026): a day of a booking over several days keeps its date", () => {
  it("moving the date is refused (nothing changes); changing its items still works", async () => {
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-10-05");
    await db.update(schema.orders).set({ paymentGroupId: id }).where(eq(schema.orders.id, id));
    const moved = await editOrderAction(id, await input(id, { date: "2027-10-12" }));
    expect(moved).toMatchObject({ ok: false });
    expect(moved.message).toMatch(/booked together with other days/);
    expect((await get(id)).eventDate).toBe("2027-10-05");
    expect((await editOrderAction(id, await input(id, { items: { [slide]: 2 } }))).ok).toBe(true);
  });
});

describe("Deep audit (Dec 1, 2026): an item turned off in Catalog after it was booked", () => {
  it("the order can still be edited: the item can be kept or lowered, never added to", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Edit Test Old", sortOrder: 2 }).returning();
    const old = (await db.insert(schema.products).values({ categoryId: c.id, name: "Old Popcorn Machine", priceCents: 5000, quantity: 4, active: true }).returning())[0].id;
    const id = await paidBooking([{ productId: slide, qty: 1 }, { productId: old, qty: 2 }], "2027-10-19");
    await db.update(schema.products).set({ active: false }).where(eq(schema.products.id, old));
    // a notes change sends the turned-off item back as it was: saved (before the fix: "no longer in the Catalog")
    expect((await editOrderAction(id, await input(id, { notes: "Gate on the left." }))).ok).toBe(true);
    // lowered: fine
    expect((await editOrderAction(id, await input(id, { items: { [slide]: 1, [old]: 1 } }))).ok).toBe(true);
    // more of it: refused, nothing changes
    const more = await editOrderAction(id, await input(id, { items: { [slide]: 1, [old]: 3 } }));
    expect(more).toMatchObject({ ok: false, message: "Not saved. One of the items is no longer in the Catalog." });
    const lines = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id));
    expect(lines.filter((l) => l.productId === old).reduce((n, l) => n + l.qty, 0)).toBe(1);
    expect(readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8")).toContain("(turned off in Catalog)");
  });
});

describe("Deep audit (Dec 1, 2026): an edit while a payment link is open", () => {
  it("says to send the link again when the total changed; not when nothing changed or no link is open", async () => {
    const { createOrderWithItems: create } = await import("@/lib/orders");
    const r = await create({ items: [{ productId: slide, qty: 1 }], eventDate: "2027-10-26", channel: "POS", status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() + 3600_000), customer: { name: "Link Open", phone: "+18455556999", address: ADDRESS } });
    if (!r.ok) throw new Error("setup");
    await ensurePriced(r.orderId);
    const changed = await editOrderAction(r.orderId, await input(r.orderId, { items: { [slide]: 2 } }));
    expect(changed.message).toBe(`Saved order number ${orderNumber(r.orderId)}. A payment link is open with the old amount: send the payment link again so the customer pays the new total.`);
    const same = await editOrderAction(r.orderId, await input(r.orderId, { notes: "Side door." }));
    expect(same.message).toBe(`Saved order number ${orderNumber(r.orderId)}.`);
  });
});

describe("Deep audit (Dec 1, 2026): the Edit Order page's total counts the order's services", () => {
  it("items quote + services + their tax = the order's real total (to the cent)", async () => {
    const { addService } = await import("@/lib/order-services");
    const { quoteAction } = await import("@/app/admin/(app)/pos/actions");
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-11-02");
    await addService(id, { name: "Setup", amount: "50.00", taxable: true }, null);
    const o = await get(id);
    const p = (await editPrefill(id))!;
    expect([p.servicesCents, p.servicesTaxCents]).toEqual([5000, o.servicesTaxCents]);
    const q = (await quoteAction({ date: p.date, items: p.items, phone: p.form.phone, address: p.form.address, thuSun: false }))!;
    expect(Math.abs(q.totalCents! + p.servicesCents + p.servicesTaxCents - o.totalCents!)).toBeLessThanOrEqual(1);
    expect(readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8")).toContain("quote.totalCents + (svc ? svc.cents + svc.tax : 0)");
  });
});

describe("Deep audit (Dec 1, 2026): a Mutze Shabbos delivery time does not follow the order to a weekday", () => {
  it("cleared on an ordinary day; any other time is kept", async () => {
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-11-09");
    await db.update(schema.orders).set({ deliveryTime: "Mutze Shabbos, delivery from 8:10 PM" }).where(eq(schema.orders.id, id));
    expect((await editOrderAction(id, await input(id, { notes: "Moved from Mutze Shabbos." }))).ok).toBe(true);
    expect((await get(id)).deliveryTime).toBeNull();
    await db.update(schema.orders).set({ deliveryTime: "10:00 AM" }).where(eq(schema.orders.id, id));
    await editOrderAction(id, await input(id, { notes: "Same day." }));
    expect((await get(id)).deliveryTime).toBe("10:00 AM");
  });
});

describe("Edit Order point 5 (Abraham, Nov 30, 10:05 PM ET): the extra charge is booked split like other bookings", () => {
  it("the difference's Bookkeeping entry has its own rentals and sales tax parts, adding up to the amount", async () => {
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-11-16");
    await editOrderAction(id, await input(id, { items: { [slide]: 2 } }));
    const due = balanceDueCents(await get(id));
    await markPaid(id, due, "sola", `SPLIT-${id}`);
    const [e] = (await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id))).filter((x) => x.ref === `SPLIT-${id}`);
    expect(e.amountCents).toBe(due);
    expect(e.rentalCents).toBeGreaterThan(0);
    expect(e.taxCents).toBeGreaterThan(0);
    expect(e.rentalCents + e.deliveryCents + e.taxCents + e.tipCents + e.servicesCents).toBe(due);
  });
});

describe("Long list item 2 (Dec 2, 2026): a save that changes nothing adds no history line", () => {
  it("three saves with no change leave no 'Order edited: no changes' lines; a real change still adds one", async () => {
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-07-13"); // a free day (the castle is taken above)
    const lines = async () => (await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, id))).filter((h) => /Order edited/.test(h.reason ?? ""));
    for (let i = 0; i < 3; i++) expect((await editOrderAction(id, await input(id))).ok).toBe(true);
    expect(await lines()).toHaveLength(0);
    expect((await editOrderAction(id, await input(id, { notes: "Gate code 1234" }))).ok).toBe(true);
    const l = await lines();
    expect(l).toHaveLength(1);
    expect(l[0].reason).not.toMatch(/no changes/);
  });
});

describe("Deep check A-10 (Dec 3, 2026): a phone that belongs to another customer", () => {
  const otherPhone = "+18455559901";
  let otherId = 0;
  beforeAll(async () => {
    [{ id: otherId }] = await db.insert(schema.customers).values({ name: "Other Family", phone: otherPhone }).returning();
  });
  it("Off (default): the booking moves to that customer, as today", async () => {
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-07-27");
    expect((await editOrderAction(id, await input(id, { phone: "(845) 555-9901" }))).ok).toBe(true);
    expect((await get(id)).customerId).toBe(otherId);
  });
  it("On: asks first; Keep changes only the phone on the order; Move moves it", async () => {

    await saveSetting("askBeforeMoveCustomer", true as never);
    // today the move above also renamed that customer to the typed name (one reason to ask first); name it back
    await db.update(schema.customers).set({ name: "Other Family" }).where(eq(schema.customers.id, otherId));
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-08-03");
    const was = (await get(id)).customerId;
    const asked = await editOrderAction(id, await input(id, { phone: "(845) 555-9901" }));
    expect(asked.ok).toBe(false);
    expect(asked.message).toBe(`This phone belongs to Other Family (customer number ${otherId}). Move this booking to Other Family, or keep it on Edit Test and only change the phone on the order?`);
    expect(asked.customerQuestion).toEqual({ otherName: "Other Family", otherId, currentName: "Edit Test" });
    expect((await get(id)).customerId).toBe(was); // nothing changed
    expect((await editOrderAction(id, await input(id, { phone: "(845) 555-9901", customerChoice: "keep" }))).ok).toBe(true);
    expect((await get(id)).customerId).toBe(was);
    expect((await get(id)).textPhone).toBe(otherPhone);
    expect((await editOrderAction(id, await input(id, { phone: "(845) 555-9901", customerChoice: "move" }))).ok).toBe(true);
    expect((await get(id)).customerId).toBe(otherId);
    await saveSetting("askBeforeMoveCustomer", false as never);
  });
});

describe("Deep check A-09 (Dec 3, 2026): a failure in the middle of an edit changes nothing", () => {
  it("pricing throws: the order, its items and its customer are exactly as before", async () => {
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-11-23"); // a day nothing else uses
    const before = await get(id);
    const lines = async () => (await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id))).map((l) => [l.productId, l.qty, l.unitPriceCents]).sort();
    const linesBefore = await lines();
    const pricing = await import("@/lib/order-pricing");
    const spy = vi.spyOn(pricing, "ensurePriced").mockRejectedValueOnce(new Error("pricing down"));
    const r = await editOrderAction(id, await input(id, { items: { [slide]: 2 }, notes: "changed", address: "99 Other Road, Monroe, NY 10950" }));
    spy.mockRestore();
    expect(r).toEqual({ ok: false, message: "Not saved. Nothing was changed." });
    const after = await get(id);
    expect(await lines()).toEqual(linesBefore);
    for (const k of ["totalCents", "notes", "deliveryAddress", "customerId", "deliveryFeeCents", "taxCents", "eventDate", "status"] as const) expect(after[k], k).toEqual(before[k]);
  });
  it("CR-11: a payment recorded while the edit was failing is kept when the order is put back", async () => {
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-11-30");
    const before = await get(id);
    const pricing = await import("@/lib/order-pricing");
    const spy = vi.spyOn(pricing, "ensurePriced").mockImplementationOnce(async () => {
      await db.update(schema.orders).set({ paidCents: before.paidCents + 1234 }).where(eq(schema.orders.id, id));
      throw new Error("pricing down");
    });
    const r = await editOrderAction(id, await input(id, { date: "2027-12-07" }));
    spy.mockRestore();
    expect(r).toEqual({ ok: false, message: "Not saved. Nothing was changed." });
    const after = await get(id);
    expect([after.eventDate, after.paidCents, after.status]).toEqual(["2027-11-30", before.paidCents + 1234, "CONFIRMED"]);
  });
  it("CR-11: the old day was booked in the gap: the order stays on the new day (never two bookings on one unit), Needs Attention", async () => {
    const OLD = "2027-12-14";
    const NEW = "2027-12-21";
    const id = await paidBooking([{ productId: castle, qty: 1 }], OLD); // the only castle
    const before = await get(id);
    const pricing = await import("@/lib/order-pricing");
    let other = 0;
    const spy = vi.spyOn(pricing, "ensurePriced").mockImplementationOnce(async () => {
      const b = await createOrderWithItems({ items: [{ productId: castle, qty: 1 }], eventDate: OLD, channel: "POS", status: "CONFIRMED", customer: { name: "Gap Customer", phone: "+18455559988", address: ADDRESS } });
      if (!b.ok) throw new Error(`setup: ${JSON.stringify(b)}`);
      other = b.orderId;
      throw new Error("pricing down");
    });
    const r = await editOrderAction(id, await input(id, { date: NEW }));
    spy.mockRestore();
    expect(other).toBeGreaterThan(0);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/^Not saved, and the order could not be put back on .* because that day is no longer free\. It stays on .* with the new items\./);
    const after = await get(id);
    expect([after.eventDate, after.status, after.paidCents]).toEqual([NEW, "NEEDS_ATTENTION", before.paidCents]);
    expect(after.totalCents).not.toBeNull(); // priced for the items it now has
    expect(after.notes).toMatch(/could not be put back on 2027-12-14: Edit Castle is no longer free on that day/);
    const onOld = await db.select({ orderId: schema.orderItems.orderId }).from(schema.orderItems).innerJoin(schema.orders, eq(schema.orders.id, schema.orderItems.orderId)).where(eq(schema.orders.eventDate, OLD));
    expect(onOld.map((x) => x.orderId)).toEqual([other]);
    const hist = await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, id));
    expect(hist.some((h) => h.toStatus === "NEEDS_ATTENTION" && /could not be put back/.test(h.reason ?? ""))).toBe(true);
  });
});

describe("audit (Dec 3, 2026): a save that changes no item, day or address", () => {
  it("keeps a paid order's price as it was and sends no payment link (fixing the notes)", async () => {
    const id = await paidBooking(undefined, "2027-07-13");
    const o = await get(id);
    // priced under older rules: $5 less delivery than today, paid in full
    await db.update(schema.orders).set({ deliveryFeeCents: o.deliveryFeeCents - 500, totalCents: o.totalCents! - 500, paidCents: o.totalCents! - 500 }).where(eq(schema.orders.id, id));
    const was = await get(id);
    const r = await editOrderAction(id, await input(id, { notes: "Gate code 1234" }));
    expect(r.ok).toBe(true);
    const after = await get(id);
    expect([after.totalCents, after.deliveryFeeCents, after.status, after.notes]).toEqual([was.totalCents, was.deliveryFeeCents, "CONFIRMED", "Gate code 1234"]);
    expect([r.chargeCents, r.payLinkSent]).toEqual([0, undefined]);
  });
  it("a failed edit puts back what it changed, never a payment that came in meanwhile", () => {
    const src = readFileSync("src/app/admin/(app)/pos/edit-actions.ts", "utf8");
    expect(src).toContain("for (const k of PAYMENT_FIELDS) delete order[k];");
    expect(src).toContain("SELECT id FROM orders WHERE id = ${o.id} FOR UPDATE");
    expect(src).toMatch(/PAYMENT_FIELDS = \["status", "paidCents", "refundedCents", "refundDueAgainCents"/);
  });
});

describe("audit (Dec 3, 2026): putting the order back fails too", () => {
  it("staff are not told that nothing was changed", async () => {
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2028-02-01");
    const pricing = await import("@/lib/order-pricing");
    const units = await import("@/lib/units");
    const spy = vi.spyOn(pricing, "ensurePriced").mockRejectedValueOnce(new Error("pricing down"));
    const spy2 = vi.spyOn(units, "releaseUnits").mockRejectedValueOnce(new Error("units down"));
    const r = await editOrderAction(id, await input(id, { items: { [slide]: 2 } }));
    spy.mockRestore();
    spy2.mockRestore();
    expect(r).toEqual({ ok: false, message: "Not saved, and the order could not be put back as it was. Open the order and check its items, day and total." });
  });
});

describe("open question Q3 (editAddKeepDeliveryOn, Off = today): items added to a paid order keep its delivery charge", () => {
  it("Off by default; Off reprices the delivery, On keeps what was paid; a new day is always priced again", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).editAddKeepDeliveryOn).toBe(false);
    const older = async (day: string) => {
      const id = await paidBooking([{ productId: slide, qty: 1 }], day);
      const o = await get(id);
      // priced under older rules: $5 less delivery than today, paid in full
      await db.update(schema.orders).set({ deliveryFeeCents: o.deliveryFeeCents - 500, totalCents: o.totalCents! - 500, paidCents: o.totalCents! - 500 }).where(eq(schema.orders.id, id));
      return get(id);
    };
    const off = await older("2028-01-04");
    expect((await editOrderAction(off.id, await input(off.id, { items: { [slide]: 2 } }))).ok).toBe(true);
    expect((await get(off.id)).deliveryFeeCents).toBe(off.deliveryFeeCents + 500);

    await saveSetting("editAddKeepDeliveryOn" as never, true as never);
    try {
      const on = await older("2028-01-11");
      const r = await editOrderAction(on.id, await input(on.id, { items: { [slide]: 2 } }));
      expect(r.ok, r.message).toBe(true);
      const after = await get(on.id);
      expect(after.deliveryFeeCents).toBe(on.deliveryFeeCents);
      expect(after.totalCents! - on.totalCents!).toBe(r.chargeCents);
      // taking an item off, or a new day: priced again as today
      const moved = await older("2028-01-18");
      expect((await editOrderAction(moved.id, await input(moved.id, { items: { [slide]: 2 }, date: "2028-01-25" }))).ok).toBe(true);
      expect((await get(moved.id)).deliveryFeeCents).toBe(moved.deliveryFeeCents + 500);
    } finally {
      await saveSetting("editAddKeepDeliveryOn" as never, false as never);
    }
  });
});
