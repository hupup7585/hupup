import { beforeAll, describe, expect, it, vi } from "vitest";

/* Main's plan, section 7 row 27 (WF-11, built by Admin as pos_quote_versions (migration 0152) + Save as Quote behind
   posQuotesOn, default Off): "Changing a quote makes version 2; version 1 is unchanged; stock is unchanged unless
   converted." Mocks copied from tests/wf-pos-quotes.test.ts. A quote never holds stock (Abraham's D-1 choice of an
   optional quote hold is still open, so none is built); converting = booking it on New Booking. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { quotePrefill, versionsOf } from "@/lib/pos-quotes";
import { saveQuoteAction } from "@/app/admin/(app)/pos/quote-actions";
import { checkBookable } from "@/lib/availability";
import { createOrderWithItems } from "@/lib/orders";

let castle = 0;
const DAY = "2027-07-20";
const input = (extra: Record<string, unknown> = {}) => ({ quoteId: null as number | null, date: DAY, items: { [castle]: 1 }, name: "Quote Verify", phone: "845-555-0812", email: "", address: "", notes: "First ask", thuSun: false, taxExempt: false, setup: false, discount: null, ...extra });

beforeAll(async () => {
  const [cat] = await db.insert(schema.categories).values({ name: "Jumping balloons" }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle Qv", priceCents: 15000, quantity: 1, active: true }).returning())[0].id;
});

describe("WF-11: quote versions, and a quote holds no stock", () => {
  it("Off by default", () => expect((SETTING_DEFAULTS as Record<string, unknown>).posQuotesOn).toBe(false));
  it("changing a quote makes version 2, version 1 is unchanged, stock is unchanged until it is booked", async () => {
    await saveSetting("posQuotesOn" as never, true as never);
    try {
      const free = await checkBookable(castle, 1, DAY);
      expect(free).toBe(1);
      const r1 = await saveQuoteAction(input());
      expect(r1).toMatchObject({ ok: true, version: 1 });
      const [v1Before] = await db.select().from(schema.posQuoteVersions).where(eq(schema.posQuoteVersions.id, r1.quoteId!));
      expect(v1Before.version).toBe(1);
      expect(await checkBookable(castle, 1, DAY)).toBe(free);

      const r2 = await saveQuoteAction(input({ quoteId: r1.quoteId, notes: "Changed: add a note" }));
      expect(r2).toMatchObject({ ok: true, version: 2, quoteId: r1.quoteId });
      expect((await versionsOf(r1.quoteId!)).map((v) => v.version)).toEqual([2, 1]);
      const [v1After] = await db.select().from(schema.posQuoteVersions).where(eq(schema.posQuoteVersions.id, r1.quoteId!));
      expect(v1After).toEqual(v1Before); // the version 1 row is exactly as it was saved
      expect(await checkBookable(castle, 1, DAY)).toBe(free);
      expect((await db.select().from(schema.orders)).length).toBe(0);

      // converted: staff open the quote on New Booking and book it; only then is the stock taken
      const pre = (await quotePrefill(r1.quoteId!))!;
      expect(pre.version).toBe(2);
      const items = Object.entries(pre.form.items).map(([productId, qty]) => ({ productId: Number(productId), qty: Number(qty) }));
      const booked = await createOrderWithItems({ items, eventDate: pre.form.date, channel: "POS", status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() + 600_000), paidCents: 0 });
      expect(booked.ok).toBe(true);
      expect(await checkBookable(castle, 1, DAY)).toBe(free - 1);
    } finally {
      await saveSetting("posQuotesOn" as never, false as never);
    }
  });
});
