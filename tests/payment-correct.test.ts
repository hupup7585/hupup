import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Q57 (Abraham, Dec 1, 2026, 10:32 PM ET): an Owner-only "Correct" button fixes a recorded payment amount. It keeps the
   old amount, who, when and why (reason required) and never charges or refunds a card. */
const who = vi.hoisted(() => ({ role: "owner" as string }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: who.role, name: who.role === "owner" ? "Owner" : "Leah" }) }));
const charged = vi.hoisted(() => ({ n: 0 }));
vi.mock("@/lib/sola", async (orig) => ({ ...(await orig<typeof import("@/lib/sola")>()), chargeCard: async () => { charged.n++; throw new Error("no"); } }));

import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { correctPaymentAction } from "@/app/admin/(app)/orders/actions";

let id = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ name: "Pc Test", phone: "+18455550177" }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CANCELLED", channel: "POS", eventDate: "2026-12-06", pickupDate: "2026-12-07", subtotalCents: 20000, totalCents: 21625, paidCents: 20000, customerId: c.id, deliveryAddress: "1 Pc Ln, Monroe NY" }).returning();
  id = o.id;
  await db.insert(schema.bookEntries).values({ entryDate: "2026-11-28", kind: "income", category: "Bookings", amountCents: 20000, rentalCents: 20000, method: "cash", orderId: id, source: "auto" });
});

const order = async () => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

describe("Correct a recorded payment amount", () => {
  it("is Owner only", async () => {
    who.role = "secretary";
    expect(await correctPaymentAction(id, "0", "not a real payment")).toEqual({ ok: false, message: "Only the Owner can correct a payment amount." });
    who.role = "owner";
  });
  it("needs a reason and a real amount", async () => {
    expect((await correctPaymentAction(id, "0", "  ")).message).toBe("Say why the amount is being corrected.");
    expect((await correctPaymentAction(id, "abc", "x")).ok).toBe(false);
    expect((await order()).paidCents).toBe(20000);
  });
  it("is refused, nothing changed, when the amount paid moved since the page was opened (Payments audit, Dec 3, 2026)", async () => {
    const r = await correctPaymentAction(id, "0", "Not a real payment", 15000); // the page showed $150; $200 is recorded now
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/^Not changed: the amount paid is now \$200\.00, not the \$150\.00 it was\./);
    expect((await order()).paidCents).toBe(20000);
    expect(readFileSync("src/app/admin/(app)/orders/[id]/CorrectPaymentPanel.tsx", "utf8")).toContain("correctPaymentAction(props.orderId, amount, reason, props.paidCents)");
  });
  it("$200 to $0: the order, the note, the activity log and Books all follow; no card is touched", async () => {
    const r = await correctPaymentAction(id, "0", "Not a real payment");
    expect(r).toEqual({ ok: true, message: "Corrected: paid is now $0.00 (was $200.00)." });
    const o = await order();
    expect(o.paidCents).toBe(0);
    expect(o.notes).toMatch(/Payment amount corrected from \$200\.00 to \$0\.00 by Owner on .+ ET: Not a real payment\. No card was charged or refunded\./);
    const [log] = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.payment_corrected"));
    expect(log.before).toEqual({ paidCents: 20000 });
    expect(log.after).toMatchObject({ paidCents: 0, reason: "Not a real payment", by: "Owner" });
    expect(log.createdAt).toBeInstanceOf(Date);
    const books = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id));
    expect(books.reduce((t, b) => t + b.amountCents, 0)).toBe(0); // the $200 was reversed
    expect(charged.n).toBe(0);
  });
  it("the same amount again is no change", async () => {
    expect((await correctPaymentAction(id, "0", "again")).ok).toBe(false);
  });
  it("the button is on the order page for the Owner only (or someone he ticked: roles and permissions, Dec 1, 2026)", () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain('{(await (await import("@/lib/staff-perms")).can(staff, "action:correctPayment")) && <CorrectPaymentPanel orderId={o.id} paidCents={o.paidCents} />}');
    expect(readFileSync("src/lib/payment-correct.ts", "utf8")).not.toMatch(/chargeCard|refundCard|sola\.refund/);
  });
});
