import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-4.4-7 / WF-4.4-8 (Dec 3, 2026), migration 0152: Save as Quote on New Booking, with a version for each
 * save, behind posQuotesOn (default Off). A Books draft quote per version; the earlier one is voided, never deleted. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: who.role }) }));
const who = vi.hoisted(() => ({ role: "owner" }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { parseQuoteForm, quotePrefill, recentQuotes, versionsOf } from "@/lib/pos-quotes";
import { saveQuoteAction } from "@/app/admin/(app)/pos/quote-actions";

let castle = 0;
const DAY = "2027-07-19";
const input = (extra: Record<string, unknown> = {}) => ({ quoteId: null as number | null, date: DAY, items: { [castle]: 2 }, name: "Quote Customer Pq", phone: "845-555-0811", email: "", address: "", notes: "Call after 5", thuSun: false, taxExempt: false, setup: false, discount: null, ...extra });

beforeAll(async () => {
  const [cat] = await db.insert(schema.categories).values({ name: "Jumping balloons" }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle Pq", priceCents: 15000, quantity: 1 }).returning())[0].id;
});

describe("WF-4.4-7 the quote form", () => {
  it("Off by default", () => expect((SETTING_DEFAULTS as Record<string, unknown>).posQuotesOn).toBe(false));
  it("checks the date, the items and the name", () => {
    expect(() => parseQuoteForm({ date: "2027-02-30", items: { 1: 1 }, name: "A" })).toThrow(/event date/);
    expect(() => parseQuoteForm({ date: DAY, items: {}, name: "A" })).toThrow(/at least one item/);
    expect(() => parseQuoteForm({ date: DAY, items: { 1: 1.5 }, name: "A" })).toThrow(/whole number/);
    expect(() => parseQuoteForm({ date: DAY, items: { 1: 1 }, name: " " })).toThrow(/name/);
    expect(parseQuoteForm({ date: DAY, items: { 1: 2, 2: 0 }, name: " A  B ", thuSun: "yes" as never })).toMatchObject({ items: { 1: 2 }, name: "A B", thuSun: false });
  });
});

describe("WF-4.4-7/8 Save as Quote", () => {
  it("is refused while the switch is off", async () => {
    expect((await saveQuoteAction(input())).message).toMatch(/turned off in Settings/);
  });
  it("saves version 1 as a Books draft quote, holds no stock, then version 2 voids version 1's quote", async () => {
    await saveSetting("posQuotesOn" as never, true as never);
    try {
      // more than in stock: a quote holds nothing, so it saves anyway
      const r1 = await saveQuoteAction(input());
      expect(r1).toMatchObject({ ok: true, version: 1 });
      expect(r1.message).toMatch(/saved \(version 1\) in Books as a draft\. It has no delivery price yet/);
      const [d1] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, r1.bookInvoiceId!));
      expect([d1.kind, d1.status, d1.customerPhone]).toEqual(["quote", "draft", "+18455550811"]);
      const lines1 = await db.select().from(schema.bookInvoiceLines).where(eq(schema.bookInvoiceLines.invoiceId, d1.id));
      expect(lines1.map((l) => [l.qty, l.unitCents, l.lineKind])).toEqual([[2, 15000, "item"]]);
      expect((await db.select({ n: sql<number>`count(*)::int` }).from(schema.orders))[0].n).toBe(0);

      const r2 = await saveQuoteAction(input({ quoteId: r1.quoteId, items: { [castle]: 1 } }));
      expect(r2).toMatchObject({ ok: true, version: 2, quoteId: r1.quoteId });
      const [old] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, d1.id));
      expect(old.status).toBe("void");
      expect(old.notes).toMatch(/^Void: Replaced by version 2 of this quote/);
      expect((await versionsOf(r1.quoteId!)).map((v) => v.version)).toEqual([2, 1]);
      const pre = await quotePrefill(r1.quoteId!);
      expect(pre).toMatchObject({ version: 2, form: { items: { [castle]: 1 }, notes: "Call after 5" } });
      const list = await recentQuotes();
      expect(list.filter((q) => q.quoteId === r1.quoteId).map((q) => q.version)).toEqual([2]);

      // a quote that became an invoice is not changed
      await db.update(schema.bookInvoices).set({ relatedInvoiceId: d1.id }).where(eq(schema.bookInvoices.id, r2.bookInvoiceId!));
      expect((await saveQuoteAction(input({ quoteId: r1.quoteId }))).message).toMatch(/already became an invoice/);
      expect((await saveQuoteAction(input({ quoteId: 999999 }))).message).toMatch(/not on the list/);
      expect((await saveQuoteAction(input({ name: "" }))).message).toMatch(/Not saved: Enter the customer's name/);
      const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "pos.quote_saved"));
      expect(log.length).toBe(2);
    } finally {
      await saveSetting("posQuotesOn" as never, false as never);
    }
  });
  it("two saves of the same version at once: the second is refused and its Books draft voided", async () => {
    const { saveQuoteVersion, parseQuoteForm: pf } = await import("@/lib/pos-quotes");
    const form = pf(input());
    const priced = { offerCents: 0, discountCents: 0, taxCents: 0, lines: [{ productId: castle, name: "Castle Pq", category: "Jumping balloons", qty: 2, unitPriceCents: 15000 }] } as never;
    const first = await saveQuoteVersion(form, priced, null, null);
    const results = await Promise.allSettled([saveQuoteVersion(form, priced, first.quoteId, null), saveQuoteVersion(form, priced, first.quoteId, null)]);
    const bad = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    if (bad.length) {
      expect(String(bad[0].reason.message)).toMatch(/just saved by someone else/);
      const voided = await db.select().from(schema.bookInvoices).where(sql`${schema.bookInvoices.notes} LIKE 'Void: Saved twice at once%'`);
      expect(voided.length).toBe(1);
    }
    expect((await versionsOf(first.quoteId)).map((v) => v.version)).toEqual([2, 1]);
  });
  it("audit: the discount checks of New Booking apply (who may, the Secretary's most)", async () => {
    await saveSetting("posQuotesOn" as never, true as never);
    who.role = "secretary";
    try {
      const off = input({ discount: { type: "percent", value: "100", reason: "Friend" } });
      expect((await saveQuoteAction(off)).message).toMatch(/^Not saved\. Only the Owner/);
      await saveSetting("officeDiscountsOn" as never, true as never);
      await saveSetting("officeDiscountMax" as never, "20" as never);
      expect((await saveQuoteAction(off)).message).toMatch(/up to \$20\.00/);
      expect((await saveQuoteAction(input({ discount: { type: "amount", value: "10", reason: "Friend" } }))).ok).toBe(true);
    } finally {
      who.role = "owner";
      await saveSetting("officeDiscountsOn" as never, false as never);
      await saveSetting("officeDiscountMax" as never, "" as never);
      await saveSetting("posQuotesOn" as never, false as never);
    }
  });
  it("New Booking shows the button and the list only while the switch is on", () => {
    const page = readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8");
    expect(page).toContain("pq.posQuotesOn(settings as unknown as Record<string, unknown>)");
    expect(page).toContain("quotes={quotesOn ? { prefill: quotePrefill } : undefined}");
    const form = readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8");
    expect(form).toContain("{props.quotes && !edit && (");
    // after a booking, the next customer starts a new quote
    expect(form.slice(form.indexOf("if (r.ok) {\n        setReadBackOpen(false);"))).toMatch(/^[\s\S]{0,800}setSavedQuote\(null\)/);
  });
});
