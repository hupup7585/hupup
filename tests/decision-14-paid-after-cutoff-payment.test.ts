import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Decision 14 (Nov 30, 2026, 10:47 PM ET, final), the payment side: a customer opened the Sola card page before the
 * Shabbes cut-off but the payment came in AFTER it. It is FLAGGED to the Owner, never silently accepted: the payment is
 * recorded (never lost), the order is "Paid after Shabbes cut-off - Owner review" (Needs attention, reason
 * paid_after_cutoff), the items stay held, each step is logged (Eastern), and the Owner's email goes out after
 * Shabbes ends (never during). No "you are all set" message to the customer. Friday Dec 4, 2026, Monroe NY.
 */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string }[], texts: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendSms: async (_to: string, body: string) => (h.texts.push(body), { sent: true }),
  sendMessage: async () => ({ sent: true }),
  sendOrderText: async () => ({ texted: true }),
  sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }),
}));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { processSolaNotice } from "@/lib/sola-notice";
import { orderNumber } from "@/lib/orders";
import { checkBookable } from "@/lib/availability";
import { latestAttentionReason } from "@/lib/status-history";
import { bookingLock, erevCandleLighting } from "@/lib/jewish-calendar";
import { holdForCardPage } from "@/lib/late-payment";
import { sendScheduledEmails } from "@/lib/inbox";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes);

afterEach(() => vi.useRealTimers());
const etString = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" }).replace(",", "");

async function linkOrder(holdUntil: Date) {
  const [c] = await db.insert(schema.categories).values({ name: `Cat ${Math.random()}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${Math.random()}`, priceCents: 20000, quantity: 1 }).returning();
  const [cu] = await db.insert(schema.customers).values({ name: "Yossi Friedman", phone: "+18455551234", email: "customer@example.com" }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", customerId: cu.id, eventDate: "2026-12-08", pickupDate: "2026-12-09", deliveryAddress: "12 Forest Road, Monroe, NY 10950", subtotalCents: 20000, totalCents: 20000, holdExpiresAt: holdUntil }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  return { id: o.id, productId: p.id };
}

describe("decision 14: paid 2 minutes after the Shabbes cut-off", () => {
  it("card page opened 1 minute before the cut-off, paid 2 minutes after: recorded, flagged, held, the Owner emailed after havdalah", async () => {
    process.env.ADMIN_EMAIL = "owner@example.com";
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    const candles = erevCandleLighting("2026-12-04")!;
    const cutoff = new Date(candles.getTime() - 15 * 60_000);
    const opened = new Date(cutoff.getTime() - 60_000);
    const paid = new Date(cutoff.getTime() + 2 * 60_000);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(opened);
    const { id, productId } = await linkOrder(new Date(opened.getTime() + 60_000));
    await holdForCardPage([id], opened); // "Agree and pay": 5 minutes on the card page (to 2 minutes past the cut-off... and on)
    vi.setSystemTime(new Date(paid.getTime() + 20_000)); // Sola's notice a few seconds after the charge
    h.emails.length = 0;
    h.texts.length = 0;
    const r = await processSolaNotice({ xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: `HU-${orderNumber(id)}`, xRefNum: "late-1", xAmount: "200.00", xAuthAmount: "200.00", xMaskedCardNumber: "4xxxxxxxxxxx1111", xEnteredDate: etString(paid) });
    expect(await r.text()).toBe("ok");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(o.paidCents).toBe(20000); // never lost
    expect(o.status).toBe("NEEDS_ATTENTION");
    expect(await latestAttentionReason(id)).toBe("paid_after_cutoff");
    expect(await checkBookable(productId, 1, "2026-12-08", db)).toBe(0); // the unit stays held
    const log = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityId, String(id)), eq(schema.auditLog.action, "order.paid_after_cutoff")));
    expect(log).toHaveLength(1);
    expect((log[0].after as { at: string }).at).toMatch(/ ET$/);
    // no "you are all set" to the customer, and nothing to the Owner during Shabbes
    expect(h.texts.join(" ")).not.toContain("payment received");
    expect(h.emails).toHaveLength(0);
    const [draft] = await db.select().from(schema.inboxDrafts).where(eq(schema.inboxDrafts.toAddress, "owner@example.com"));
    expect(draft.subject).toContain("paid after the Shabbos cut-off"); // written "Shabbos" (Z15)
    const havdalah = bookingLock(new Date(candles.getTime() + 60_000)).opensAt!; // when the phone opens Saturday night
    expect(draft.sendAt!.getTime()).toBe(havdalah.getTime());
    // the scheduled send during Shabbes sends nothing; after havdalah it goes out
    vi.setSystemTime(new Date("2026-12-05T18:00:00Z"));
    await sendScheduledEmails(new Date("2026-12-05T18:00:00Z"));
    expect(h.emails).toHaveLength(0);
    const after = new Date(havdalah.getTime() + 5 * 60_000);
    vi.setSystemTime(after);
    await sendScheduledEmails(after);
    const sent = h.emails.find((e) => e.to === "owner@example.com");
    expect(sent?.subject).toContain(`order #${orderNumber(id)}`);
    expect(sent?.text).toContain("Please review before confirming.");
  });

  it("a payment before the cut-off is confirmed as always (no flag)", async () => {
    const candles = erevCandleLighting("2026-12-04")!;
    const early = new Date(candles.getTime() - 3 * 3600_000);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(early);
    const { id } = await linkOrder(new Date(early.getTime() + 10 * 60_000));
    const r = await processSolaNotice({ xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: `HU-${orderNumber(id)}`, xRefNum: "early-1", xAmount: "200.00", xAuthAmount: "200.00", xMaskedCardNumber: "4xxxxxxxxxxx1111", xEnteredDate: etString(early) });
    expect(await r.text()).toBe("ok");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(o.status).toBe("CONFIRMED");
  });
});
