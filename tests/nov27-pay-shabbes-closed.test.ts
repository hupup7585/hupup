import { afterEach, beforeEach, describe, expect, it, vi, beforeAll } from "vitest";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes); // the times this file was written with (closing line, Dec 1, 2026)

/*
 * Abraham, Nov 27, 2026 (item 2): payment links do not work on Shabbes and Yom Tov. From the phone's cut-off (15
 * minutes before candle lighting) until the phone reopens, the pay page shows a closed notice (no card form) and the
 * server rejects a direct payment request. Right after Shabbes ends the same link works again.
 */
const h = vi.hoisted(() => ({ redirected: "", order: null as unknown }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "1.2.3.4", "user-agent": "UA" }) }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => ((h.redirected = u), undefined), notFound: () => { throw new Error("not found"); } }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
vi.mock("@/lib/order-pricing", () => ({ ensurePriced: async () => true, ensureGroupPriced: async () => true }));
vi.mock("@/lib/orders", async (orig) => ({
  ...(await orig<typeof import("@/lib/orders")>()),
  getPaymentGroup: async () => (h.order ? ((o: any) => ({ primary: o, orders: [o], due: o.order.totalCents - o.order.paidCents }))(h.order) : null),
}));
vi.mock("@/lib/rental-terms", async (orig) => ({ ...(await orig<typeof import("@/lib/rental-terms")>()), recordTermsAcceptance: async () => 1 }));

process.env.AUTH_SECRET = "test-secret-at-least-24-characters-long";
process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
const { agreeAndPayAction } = await import("@/app/pay/[orderId]/actions");
const { default: PayPage } = await import("@/app/pay/[orderId]/page");
const { payToken } = await import("@/lib/rental-terms");
const { PAYMENTS_CLOSED_PLACEHOLDER, paymentsClosedLine } = await import("@/lib/payments-closed");
const { bookingLock, erevCandleLighting, calendarDefaults } = await import("@/lib/jewish-calendar");

const pinned = process.env.HUP_CALENDAR_NOW;
const setNow = (d: Date) => (process.env.HUP_CALENDAR_NOW = d.toISOString());
const S = calendarDefaults();
const candles = erevCandleLighting("2026-11-20", S)!; // Friday, Parshas Vayeitzei
const tenBefore = new Date(candles.getTime() - 10 * 60_000);
const shabbesEnds = new Date(bookingLock(new Date("2026-11-21T17:00:00Z"), S).opensAt!.getTime() - 2 * 60_000); // Rabbeinu Tam (Abraham, Nov 29, 2026: the link opens at Shabbes end)
const SHABBES_TEXT = "Our payments are closed for Shabbos, this link will open again right after Shabbos, on Mutze Shabbos at 5:44 PM, and stay open for two hours, until 7:44 PM. Please make sure to finish your payment then, and your order will be all set. A good Shabbos!";

beforeEach(() => {
  h.redirected = "";
  h.order = { order: { id: 7, status: "PENDING_PAYMENT", subtotalCents: 25000, totalCents: 28113, paidCents: 0, eventDate: "2026-11-23", pickupDate: "2026-11-24", deliveryFeeCents: 0, taxCents: 0, taxPercent: "8.125", offerDiscountCents: 0, offerNote: null }, items: [], services: [], customer: { id: 3, phone: "+18455550100", name: "Y F", email: null } };
});
afterEach(() => {
  process.env.HUP_CALENDAR_NOW = pinned;
});
const page = async () => JSON.stringify(await PayPage({ params: Promise.resolve({ orderId: "7" }), searchParams: Promise.resolve({ t: payToken(7) }) }));

describe("payment links on Shabbes and Yom Tov", () => {
  it("the window: 15 minutes before candle lighting until Shabbes ends (Rabbeinu Tam; Abraham, Nov 29, 2026: his Shabbes words)", async () => {
    expect(await paymentsClosedLine(new Date(candles.getTime() - 16 * 60_000))).toBeNull();
    expect(await paymentsClosedLine(new Date(candles.getTime() - 15 * 60_000))).toBe(SHABBES_TEXT);
    expect(await paymentsClosedLine(new Date("2026-11-21T17:00:00Z"))).toBe(SHABBES_TEXT); // Shabbes noon
    expect(await paymentsClosedLine(new Date(shabbesEnds.getTime() - 60_000))).toBe(SHABBES_TEXT);
    expect(await paymentsClosedLine(shabbesEnds)).toBeNull();
    // Yom Tov too (first day of Pesach 2027, Thursday April 22)
    expect(await paymentsClosedLine(new Date("2027-04-22T16:00:00Z"))).toBe(PAYMENTS_CLOSED_PLACEHOLDER);
  });

  it("link opened 10 minutes before candle lighting: closed notice, no card form; a direct payment request is rejected", async () => {
    setNow(tenBefore);
    const html = await page();
    expect(html).toContain("data-payments-closed");
    expect(html).toContain("Thank You for Booking with Hup Up Attractions!"); // capitals guide: "with" is a short word
    expect(html).toContain("A Good Shabbos!"); // the blessing heading (Abraham, Nov 30, 12:39 and 12:42 AM)
    expect(html).not.toContain("data-rental-window");
    expect(html).not.toMatch(/PayForm|xAmount/);
    const r = await agreeAndPayAction(7, payToken(7), true);
    expect(r).toEqual({ error: SHABBES_TEXT });
    expect(h.redirected).toBe(""); // never sent to the card page
  });

  it("deep check 06:00 M39: an expired link (every day released, nothing due) is closed too: no Check availability again button", async () => {
    setNow(tenBefore);
    h.order = { order: { id: 7, status: "CANCELLED", subtotalCents: 25000, totalCents: 0, paidCents: 0, eventDate: "2026-11-23", pickupDate: "2026-11-24", holdExpiresAt: new Date(tenBefore.getTime() - 3600_000), deliveryFeeCents: 0, taxCents: 0, taxPercent: "8.125", offerDiscountCents: 0, offerNote: null }, items: [{ qty: 1 }], services: [], customer: { id: 3, phone: "+18455550100", name: "Y F", email: null } };
    const html = await page();
    expect(html).toContain("data-payments-closed");
    expect(html).not.toContain("data-check-again");
  });

  it("right after Shabbes ends the same link works again automatically", async () => {
    setNow(new Date(shabbesEnds.getTime() + 60_000));
    expect(await page()).not.toContain("data-payments-closed");
    h.redirected = "";
    await agreeAndPayAction(7, payToken(7), true);
    expect(h.redirected).toContain("xAmount=281.13");
  });

  it("the placeholder is short and neutral, and on the Open decisions list for Abraham", async () => {
    expect(PAYMENTS_CLOSED_PLACEHOLDER).toBe("Payments are closed at this time.");
    const doc = (await import("node:fs")).readFileSync("docs/open-decisions-for-abraham.md", "utf8");
    expect(doc).toContain(PAYMENTS_CLOSED_PLACEHOLDER);
    expect(doc).toMatch(/hold/i);
    expect(doc).toMatch(/website checkout/i);
  });
});

describe("Admin plan (Nov 28, 2026): the closed notice is editable by the Owner", () => {
  it("starts as the placeholder; published words show instead; blank goes back to the placeholder", async () => {
    const { SETTING_DEFAULTS, saveSetting } = await import("@/lib/settings");
    const { configDef, validateConfig } = await import("@/lib/config-registry");
    const { CONFIG_EXPLANATIONS } = await import("@/lib/config-explanations");
    expect(SETTING_DEFAULTS.payClosedNotice).toBe(PAYMENTS_CLOSED_PLACEHOLDER);
    const def = configDef("payClosedNotice")!;
    expect(def).toMatchObject({ type: "text", wording: true, mode: "edit" });
    expect(CONFIG_EXPLANATIONS.payClosedNotice?.what).toMatch(/15 minutes before candle lighting/);
    expect(validateConfig(def, "Payments open after Shabbes.")).toEqual({ ok: true, value: "Payments open after Shabbes." });
    expect(validateConfig(def, "x".repeat(201)).ok).toBe(false);
    expect(validateConfig(def, "see https://evil.example").ok).toBe(false);
    expect(validateConfig(def, "<b>hi</b>").ok).toBe(false);
    const sat = new Date("2027-04-22T16:00:00Z"); // Yom Tov (Pesach): the notice is for Yom Tov now; Shabbes has Abraham's words
    try {
      await saveSetting("payClosedNotice", "Payments open after Shabbes.", null);
      expect(await paymentsClosedLine(sat)).toBe("Payments open after Shabbos."); // written: Shabbos (Abraham, Nov 30, 12:42 AM)
      // a weekday stays open whatever the words
      expect(await paymentsClosedLine(new Date("2026-11-17T17:00:00Z"))).toBeNull();
      await saveSetting("payClosedNotice", "   ", null);
      expect(await paymentsClosedLine(sat)).toBe(PAYMENTS_CLOSED_PLACEHOLDER);
    } finally {
      await saveSetting("payClosedNotice", PAYMENTS_CLOSED_PLACEHOLDER, null);
    }
  });

  it("publishing customer words needs the Owner's 'I approve these exact words'", async () => {
    const { saveDraft, publishDraft } = await import("@/lib/config-versions");
    await saveDraft("payClosedNotice", "Payments open after Shabbes.", null, "test");
    const { db: d0, schema: s0 } = await import("@/lib/db");
    const rows = await d0.select().from(s0.configVersions);
    const v = rows.filter((r: any) => r.key === "payClosedNotice").at(-1) as any;
    await expect(publishDraft("payClosedNotice", v.id, null)).rejects.toThrow(/approve the exact words/);
  });
});
