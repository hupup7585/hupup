import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Abraham's list (Dec 3, 2026, 2:52 PM ET), Admin, the Orders list: A346 columns, A347 saved views, A349 bulk team note
   or to-do, A351 Terms filter, A765 Amount Due. Each switch Off = the list exactly as today. A350 (bulk delete, bulk line
   edits) and bulk Mark Returned are not built: questions for Abraham. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as L from "@/lib/orders-list-views";

const KEYS = ["ordersColumnsPickOn", "ordersSavedViewsOn", "ordersTermsFilterOn", "ordersDueColumnOn", "ordersBulkOn"];
const mkOrder = async () => (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-06-01", pickupDate: "2027-06-02", subtotalCents: 10000, totalCents: 10000 } as never).returning())[0];

describe("orders list views", () => {
  it("all Off by default: today's columns in today's order, the hide list ignored", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    for (const k of KEYS) expect(d[k], k).toBe(false);
    expect(L.shownColumns(d, "customer,total")).toEqual(["number", "customer", "dates", "items", "channel", "placedBy", "total", "paid", "status"]);
  });
  it("columns: hidden ones drop, Order always stays, Amount Due after Paid", () => {
    const st = { ordersColumnsPickOn: true, ordersDueColumnOn: true };
    expect(L.shownColumns(st, "number,customer,items")).toEqual(["number", "dates", "channel", "placedBy", "total", "paid", "due", "status"]);
  });
  it("amount due follows the balance rule, never below zero, nothing on a cancelled order", () => {
    expect(L.amountDueCents({ total_cents: 10000, subtotal_cents: 9000, paid_cents: 2500 })).toBe(7500);
    expect(L.amountDueCents({ total_cents: null, subtotal_cents: 9000, paid_cents: 0 })).toBe(9000);
    expect(L.amountDueCents({ total_cents: 10000, subtotal_cents: 10000, paid_cents: 12000 })).toBe(0);
    expect(L.amountDueCents({ total_cents: 10000, subtotal_cents: 10000, paid_cents: 10000, refund_due_again_cents: 3000 })).toBe(3000);
    expect(L.amountDueCents({ total_cents: 10000, subtotal_cents: 10000, paid_cents: 0, status: "CANCELLED" })).toBe(0);
  });
  it("terms filter uses the saved Terms records", async () => {
    const a = await mkOrder();
    const b = await mkOrder();
    await db.insert(schema.termsAcceptances).values({ orderId: a.id, termsVersion: "1", termsHash: "h", termsText: "t", method: "web", acceptanceStatement: "I agree" } as never);
    const signed = await L.signedOrderIds([a.id, b.id]);
    expect([...signed]).toEqual([a.id]);
    expect(L.termsFilter([a, b], "signed", signed).map((o) => o.id)).toEqual([a.id]);
    expect(L.termsFilter([a, b], "unsigned", signed).map((o) => o.id)).toEqual([b.id]);
    expect(L.termsFilter([a, b], "", signed).length).toBe(2);
  });
  it("saved views: own only, cleaned address, taken off not deleted, logged", async () => {
    expect(L.cleanViewQuery("?status=OPEN&evil=1&hide=items&q=Cohen")).toBe("q=Cohen&status=OPEN&hide=items");
    await expect(L.saveView(5, " ", "")).rejects.toBeInstanceOf(L.ViewError);
    const id = await L.saveView(5, "Open This Week", "status=OPEN&from=2027-06-01");
    expect(await L.listViews(5)).toEqual([{ id, name: "Open This Week", query: "status=OPEN&from=2027-06-01" }]);
    expect(await L.listViews(6)).toEqual([]);
    expect(await L.removeView(6, id)).toBe(false);
    expect(await L.removeView(5, id)).toBe(true);
    expect(await L.listViews(5)).toEqual([]);
    expect((await db.select().from(schema.staffEntries).where(eq(schema.staffEntries.id, id)))[0].status).toBe("removed");
    const acts = (await db.select().from(schema.auditLog)).map((r) => r.action);
    expect(acts).toEqual(expect.arrayContaining(["orders.view_save", "orders.view_remove"]));
  });
  it("bulk: only real order numbers, at most 200", async () => {
    const o = await mkOrder();
    expect(L.parseIds(["1", "x", "1", "2;drop", String(o.id)])).toEqual([1, o.id]);
    expect(await L.existingOrderIds([o.id, 99999999])).toEqual([o.id]);
    expect(L.parseIds(Array.from({ length: 300 }, (_, i) => String(i + 1))).length).toBe(200);
  });
  it("wired: the page reads each switch; bulk only adds notes or to-dos and checks their own switches", () => {
    const page = readFileSync("src/app/admin/(app)/orders/page.tsx", "utf8");
    for (const f of ["shownColumns(lvSt", "ordersTermsFilterOn(lvSt)", "ordersBulkOn(lvSt)", "ordersSavedViewsOn(lvSt)", "data-amount-due"]) expect(page).toContain(f);
    const act = readFileSync("src/app/admin/(app)/orders/list-actions.ts", "utf8");
    expect(act).toContain("X.orderThreadOn(s)");
    expect(act).toContain("X.orderChecklistOn(s)");
    expect(act).not.toMatch(/status:|paidCents|delete\(/);
  });
});
