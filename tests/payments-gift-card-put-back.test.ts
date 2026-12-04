import { describe, expect, it, vi } from "vitest";

/*
 * Payments deep audit (Dec 4, 2026): a gift card use that is put back (the order's payment was refused) is put back
 * once only, even if asked twice (a retry), and the put-back is in the Activity log. Never a delete; nothing charged.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { issueGiftCard, lookupGiftCard, putBackGiftCardUse, takeFromGiftCard } from "@/lib/gift-cards";

const by = { userId: null, name: "Owner" };

describe("gift card put-back", () => {
  it("puts a use back once; a second call changes nothing; logged", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2026-12-15", pickupDate: "2026-12-16", deliveryAddress: "5 Forest Rd, Kiryas Joel, NY 10950", subtotalCents: 20000 }).returning();
    const g = await issueGiftCard({ cents: 10000 }, by);
    expect(g.ok).toBe(true);
    const take = await takeFromGiftCard(g.code!, o.id, 4000, by);
    expect(take.ok).toBe(true);
    if (!take.ok) return;
    const balance = async () => (await db.select().from(schema.giftCards).where(eq(schema.giftCards.code, take.code)))[0].balanceCents;
    expect(await balance()).toBe(6000);
    expect(await putBackGiftCardUse(take.useId, "the payment was not recorded", by)).toBe(true);
    expect(await balance()).toBe(10000);
    expect(await putBackGiftCardUse(take.useId, "the payment was not recorded", by)).toBe(false);
    expect(await balance()).toBe(10000);
    const uses = await db.select().from(schema.giftCardUses).where(eq(schema.giftCardUses.orderId, o.id));
    expect(uses.map((u) => u.cents).sort((a, b) => a - b)).toEqual([-4000, 4000]);
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "gift_card.put_back"));
    expect(log).toHaveLength(1);
    expect(log[0].after).toMatchObject({ useId: take.useId, orderId: o.id, cents: 4000 });
    // a second use of the same amount on the same order is its own use: it can be put back too
    const take2 = await takeFromGiftCard(g.code!, o.id, 4000, by);
    expect(take2.ok && (await putBackGiftCardUse(take2.useId, "refused again", by))).toBe(true);
    expect(await balance()).toBe(10000);
    expect(lookupGiftCard).toBeTypeOf("function");
  });

  it("a put-back line never counts as a use to put back", async () => {
    const [line] = await db.select().from(schema.giftCardUses).where(eq(schema.giftCardUses.cents, -4000)).limit(1);
    expect(await putBackGiftCardUse(line.id, "x", by)).toBe(false);
  });
});

describe("gift card void", () => {
  it("voids once, under the card's lock; a voided card cannot be used", async () => {
    const { voidGiftCard } = await import("@/lib/gift-cards");
    const g = await issueGiftCard({ cents: 2500 }, by);
    expect((await voidGiftCard(g.code!, "", by)).ok).toBe(false);
    const r = await voidGiftCard(g.code!, "lost", by);
    expect(r).toMatchObject({ ok: true });
    expect(r.message).toContain("$25.00 was left");
    expect((await voidGiftCard(g.code!, "again", by)).message).toBe("This gift card is already voided.");
    const [o] = await db.select().from(schema.orders).limit(1);
    expect(await takeFromGiftCard(g.code!, o.id, 100, by)).toMatchObject({ ok: false, message: "This gift card is voided." });
  });
});

describe("gift card issue: a double click issues one card", () => {
  it("the same amount by the same person within 15 seconds is refused; another amount is not", async () => {
    const who = { userId: 7, name: "Owner" };
    const a = await issueGiftCard({ cents: 3300, customerId: 41 }, who);
    expect(a.ok).toBe(true);
    const b = await issueGiftCard({ cents: 3300, customerId: 41 }, who);
    expect(b.ok).toBe(false);
    expect(b.message).toContain("pressed twice");
    expect((await issueGiftCard({ cents: 3400, customerId: 41 }, who)).ok).toBe(true);
    expect((await issueGiftCard({ cents: 3300, customerId: 42 }, who)).ok).toBe(true);
    const n = (await db.select().from(schema.giftCards).where(eq(schema.giftCards.initialCents, 3300))).length;
    expect(n).toBe(2);
  });
});

describe("gift card issue keyed on the Sola reference (Website W3, Dec 4, 2026)", () => {
  it("one card per Sola reference; two buyers of the same amount seconds apart each get a card", async () => {
    const site = { userId: null, name: "Website" };
    const a = await issueGiftCard({ cents: 5100, note: "Website sale GC-1", solaRef: "S100" }, site);
    expect(a.ok).toBe(true);
    const again = await issueGiftCard({ cents: 5100, note: "Website sale GC-1", solaRef: "S100" }, site);
    expect(again).toMatchObject({ ok: true, code: a.code });
    const b = await issueGiftCard({ cents: 5100, note: "Website sale GC-2", solaRef: "S101" }, site);
    expect(b.ok).toBe(true);
    expect(b.code).not.toBe(a.code);
    const n = (await db.select().from(schema.giftCards).where(eq(schema.giftCards.initialCents, 5100))).length;
    expect(n).toBe(2);
    // without a reference the 15-second double-click guard still applies
    expect((await issueGiftCard({ cents: 5200 }, site)).ok).toBe(true);
    expect((await issueGiftCard({ cents: 5200 }, site)).ok).toBe(false);
  });
});
