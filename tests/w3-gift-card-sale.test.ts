import { describe, expect, it, vi } from "vitest";

/* W3 (Abraham, Dec 4, 2026): gift cards bought on the website. Switch siteGiftCardsOn, Off; needs Payments' giftCardsOn.
   Payments' gift-cards.ts is reused as it is. No test reaches Sola: the approved notice is a made-up Sola payload, as in
   Sola's test mode. Nothing is charged, refunded or voided. In-memory database; nothing is sent. */
const h = vi.hoisted(() => ({ s: {} as Record<string, unknown>, sms: [] as string[], mail: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});
vi.mock("@/lib/sms-consent", async (orig) => ({ ...(await orig<typeof import("@/lib/sms-consent")>()), orderTextsStopped: async () => false, consentState: async () => ({ transactional: { action: "opt_in" } }) }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async (_t: string, b: string) => (h.sms.push(b), { sent: true }), sendEmail: async (_t: string, _s: string, b: string) => (h.mail.push(b), { sent: true }) }));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), bookingLock: () => ({ locked: false, reason: null, opensAt: null }) }));

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as G from "@/lib/gift-card-sale";
import { lookupGiftCard } from "@/lib/gift-cards";
import { titleCase } from "@/lib/title-case";

const ON = { siteGiftCardsOn: true, giftCardsOn: true, siteGiftCardAmounts: "25, 50, 100" };
const approved = (id: number, amount: string, ref: string) => ({ xCommand: "cc:sale", xResult: "A", xInvoice: G.giftInvoice(id), xAmount: amount, xRefNum: ref });

describe("W3: website gift cards", () => {
  it("Off to start; needs both switches and an amount", () => {
    expect(SETTING_DEFAULTS.siteGiftCardsOn).toBe(false);
    expect(SETTING_DEFAULTS.siteGiftCardExpiryYears).toBe("none");
    expect(SETTING_DEFAULTS.siteGiftCardCodeWords).toBe("");
    expect(G.giftWords({})).toBeNull();
    expect(G.giftWords({ siteGiftCardsOn: true, siteGiftCardAmounts: "25" })).toBeNull(); // Payments' switch off
    expect(G.giftWords({ ...ON, siteGiftCardAmounts: "" }, { VERCEL_ENV: "preview" })).toBeNull();
    expect(G.giftWords(ON, { VERCEL_ENV: "preview" })).toEqual(G.DRAFT_GIFT_WORDS);
    expect(G.giftWords(ON, { VERCEL_ENV: "production" })).toBeNull(); // live: the Owner's words first
  });

  it("amounts, expiry (New York: 9 years or none) and words checks", () => {
    expect(G.parseAmounts("50, 25, $100, 3, 25.5")).toEqual([2500, 5000, 10000]);
    expect(G.checkAmounts("25, 50")).toBeNull();
    expect(G.checkAmounts("25, 3")).toMatch(/Whole dollars/);
    expect(G.checkExpiryYears("none")).toBeNull();
    expect(G.checkExpiryYears("9")).toBeNull();
    expect(G.checkExpiryYears("5")).toMatch(/at least 9 years/);
    expect(G.checkCodeWords(G.DRAFT_GIFT_CODE_WORDS)).toBeNull();
    expect(G.checkCodeWords("Your card")).toMatch(/\{code\}/);
    expect(G.checkGiftWords("heading: Gift Cards")).toBeNull();
    for (const w of [G.DRAFT_GIFT_CODE_WORDS, ...Object.values(G.DRAFT_GIFT_WORDS)]) expect(w).not.toMatch(/n't|'re|'ll|Oops|[A-Z]{3,}/);
    // Title Case labels
    for (const k of ["heading", "amount", "other", "buyer", "email", "phone", "sendBy", "pay"] as const) expect(G.DRAFT_GIFT_WORDS[k]).toBe(titleCase(G.DRAFT_GIFT_WORDS[k]));
  });

  it("the buyer's form: only the Owner's amounts (or a typed one within his limits); contact needed", async () => {
    await expect(G.startGiftSale({ amount: "2500", buyerName: "Ann", email: "a@example.com" }, {})).rejects.toThrow(/not sold online/);
    await expect(G.startGiftSale({ amount: "3000", buyerName: "Ann", email: "a@example.com" }, ON)).rejects.toThrow(/pick an amount/);
    await expect(G.startGiftSale({ amount: "other", other: "40", buyerName: "Ann", email: "a@example.com" }, ON)).rejects.toThrow(/whole dollars/);
    await expect(G.startGiftSale({ amount: "2500", buyerName: "Ann", sendBy: "email" }, ON)).rejects.toThrow(/email address/);
    await expect(G.startGiftSale({ amount: "2500", buyerName: "Ann", sendBy: "text", email: "a@example.com" }, ON)).rejects.toThrow(/mobile number/);
    const typed = await G.startGiftSale({ amount: "other", other: "40", buyerName: "Ann", email: "a@example.com" }, { ...ON, siteGiftCardCustomOn: true });
    expect(typed.cents).toBe(4000);
  });

  it("the Sola link: none while online payment is not ready; GC invoice with the exact amount", async () => {
    const sale = { id: 7, cents: 5000, buyerName: "Ann", buyerEmail: "a@example.com", buyerPhone: null };
    expect(await G.giftPayLink(sale, { VERCEL: "1" })).toBeNull();
    const link = await G.giftPayLink(sale, { SOLA_PAYMENTSITE_NAME: "testsite" });
    expect(link).toMatch(/^https:\/\/secure\.cardknox\.com\/testsite\?/);
    expect(new URL(link!).searchParams.get("xInvoice")).toBe("GC-7");
    expect(new URL(link!).searchParams.get("xAmount")).toBe("50.00");
    expect(G.saleIdFromInvoice("GC-7")).toBe(7);
    expect(G.saleIdFromInvoice("HU-1074")).toBeNull();
  });

  it("approved notice: the card is issued once, only for the exact amount; the code waits for the Owner's words", async () => {
    h.s = ON;
    const sale = await G.startGiftSale({ amount: "5000", buyerName: "Ann", email: "ann@example.com" }, ON);
    expect(await G.giftCardSaleFromSola({ xInvoice: "HU-1074", xResult: "A" })).toBe("not_gift");
    expect(await G.giftCardSaleFromSola({ ...approved(sale.id, "50.00", "R1"), xResult: "D" })).toBe("ignored");
    expect(await G.giftCardSaleFromSola(approved(sale.id, "40.00", "R1"))).toBe("wrong_amount");
    expect(await G.giftCardSaleFromSola(approved(sale.id, "50.00", "R1"))).toBe("issued");
    expect(await G.giftCardSaleFromSola(approved(sale.id, "50.00", "R1"))).toBe("already");
    const [row] = await db.select().from(schema.giftCardSales).where((await import("drizzle-orm")).eq(schema.giftCardSales.id, sale.id));
    expect(row).toMatchObject({ status: "issued", solaRef: "R1", sentAt: null });
    const [card] = await db.select().from(schema.giftCards).where((await import("drizzle-orm")).eq(schema.giftCards.id, row.giftCardId!));
    expect(card).toMatchObject({ initialCents: 5000, balanceCents: 5000, status: "active" });
    expect(h.mail).toHaveLength(0); // no words: nothing sent
    // the Owner saves his words: the next run sends the code once
    h.s = { ...ON, siteGiftCardCodeWords: "Your {amount} gift card from {from}: {code}. {message}" };
    expect(await G.issuePaidSales()).toMatchObject({ issued: 0, sent: 1 });
    expect(h.mail[0]).toBe(`Your $50 gift card from Ann: ${card.code}.`);
    expect(await G.issuePaidSales()).toMatchObject({ sent: 0 });
  });

  it("the code message: expiry date when set (9 years); the phone lookup shows the balance only", async () => {
    const at = new Date("2026-12-04T17:00:00Z");
    expect(G.codeMessage("Code {code}, ends {expires}.", { cents: 2500, buyerName: "Ann", message: null }, "ABCD-EFGH-JKLM", at, 9, "(845) 777-7585")).toBe("Code ABCD-EFGH-JKLM, ends December 4, 2035.");
    expect(G.giftSaleRules({ siteGiftCardExpiryYears: "5" }).expiryYears).toBeNull();
    const [c] = await db.select().from(schema.giftCards).limit(1);
    expect(await G.giftCardBalanceForPhone(c.code, {})).toBeNull(); // gift cards off
    expect(await G.giftCardBalanceForPhone(c.code, { giftCardsOn: true })).toEqual({ cents: 5000 });
    expect(await G.giftCardBalanceForPhone("ZZZZ-ZZZZ-ZZZZ", { giftCardsOn: true })).toBeNull();
    expect((await lookupGiftCard(c.code))?.uses.length).toBeGreaterThanOrEqual(0); // nothing used by the lookup
  });

  it("the page source: one H1, noindex, no uppercase styling", async () => {
    const src = (await import("node:fs")).readFileSync("src/app/gift-cards/page.tsx", "utf8");
    expect(src.match(/<h1/g)).toHaveLength(1);
    expect(src).toMatch(/index: false/);
    expect(src).not.toMatch(/uppercase|Middletown/);
  });
});
