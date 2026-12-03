import { describe, expect, it, vi } from "vitest";

/* Books deep check B-04 (Dec 3, 2026): when the books could not record a payment, an activity log line and one email to
   the Owner per order; Bookkeeping lists the order and records the rest after a click, once. */
const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ userId: null, role: "owner" }) }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async (to: string, subject: string) => (mail.sent.push({ to, subject }), { sent: true }) }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";
import { todayISO } from "@/lib/dates";
import { OWNER_ALERT_LIST } from "@/lib/owner-alert-routes";

process.env.ADMIN_EMAIL = "owner@example.com";
const call = async (fn: (f: FormData) => Promise<unknown>, o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  try {
    await fn(f);
    return "";
  } catch (e) {
    return String((e as Error).message);
  }
};

describe("the books could not record a payment", () => {
  it("is on the Owner alerts list", () => {
    expect(OWNER_ALERT_LIST.find((a) => a.id === "books_failed")?.label).toBe("Books could not record a payment (once per order)");
  });
  it("activity log line each time, one email per order; listed in the Order Totals Check; recorded once after a click", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-05-10", pickupDate: "2027-05-11", subtotalCents: 10_000, taxCents: 813, totalCents: 10_813, paidCents: 10_813, refundedCents: 0, paymentMethod: "cash" }).returning();
    const spy = vi.spyOn(db, "transaction").mockRejectedValueOnce(new Error("database hiccup")).mockRejectedValueOnce(new Error("database hiccup"));
    await B.recordBookingPayment(o.id, 5_000, "cash", null, todayISO());
    await B.recordBookingPayment(o.id, 5_813, "cash", null, todayISO());
    spy.mockRestore();
    const logged = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "books.record_failed"), eq(schema.auditLog.entityId, `order:${o.id}`)));
    expect(logged).toHaveLength(2);
    expect((logged[0].after as { error: string }).error).toBe("database hiccup");
    expect(mail.sent.filter((m) => m.subject === "Hup Up Attractions: the books could not record a payment")).toHaveLength(1);
    expect(await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, o.id))).toHaveLength(0);
    const { reconcileOrders } = await import("@/lib/order-reconcile");
    const { recordMissingInBooksAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    expect((await reconcileOrders()).filter((m) => m.id === o.id).map((m) => m.check)).toEqual(["books"]);
    expect(await call(recordMissingInBooksAction, { orderId: String(o.id) })).toContain("Recorded $108.13 in the books for this booking.");
    // Books audit (Dec 3, 2026): it is in the Activity log, with the amount in the books before and after
    const [log] = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "books.missing_payment_recorded"), eq(schema.auditLog.entityId, String(o.id))));
    expect(log.after).toMatchObject({ recordedCents: 10813 });
    const lines = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, o.id));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ amountCents: 10_813, taxCents: 813, method: "cash" });
    expect(await call(recordMissingInBooksAction, { orderId: String(o.id) })).toContain("Nothing to record");
    expect((await reconcileOrders()).filter((m) => m.id === o.id)).toEqual([]);
  });
});
