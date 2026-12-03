import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/* B-20 gap (Dec 3, 2026): the balance after a deposit, paid by the payment link. Admin switch depositBalanceByLink, Off
   to start = today exactly (a confirmed order's link is "not waiting for payment" and the pay button refuses). On, with
   deposits active: the server works out the balance, the customer goes to Sola's card page for exactly that, and Sola's
   signed notice records it (status stays CONFIRMED, each day of a group gets its own balance, the same reference counted
   once). No new customer words: the balance line comes only from approved balance words. Memory DB, simulated Sola:
   the card page is only a link built here; nothing calls Sola and nothing is charged. */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string }[], texts: [] as string[], redirected: "" }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }),
  sendSms: async (_to: string, body: string) => (h.texts.push(body), { sent: true }),
  sendMessage: async () => ({ sent: true }),
  sendOrderText: async () => ({ texted: true }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "1.2.3.4", "user-agent": "Mozilla/5.0" }) }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => ((h.redirected = u), undefined), notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
vi.mock("@/lib/order-pricing", async (orig) => ({ ...(await orig<typeof import("@/lib/order-pricing")>()), ensurePriced: async () => true, ensureGroupPriced: async () => true }));
vi.mock("@/lib/rental-terms", async (orig) => ({ ...(await orig<typeof import("@/lib/rental-terms")>()), recordTermsAcceptance: async () => 1 }));

process.env.AUTH_SECRET = "test-secret-at-least-24-characters-long";
process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
process.env.ADMIN_EMAIL = "owner@example.com";
const envBefore = process.env.VERCEL_ENV;
afterAll(() => {
  if (envBefore === undefined) delete process.env.VERCEL_ENV;
  else process.env.VERCEL_ENV = envBefore;
});

import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, getSettings, SETTING_DEFAULTS } from "@/lib/settings";
import { getPaymentGroup, markGroupPaid, markPaid, orderNumber } from "@/lib/orders";
import { BALANCE_LINK_STARTED, balanceByLinkOn, balanceWordsText, linkBalance } from "@/lib/deposit-balance-link";
import { holdEnded } from "@/lib/late-payment";
import { configDef } from "@/lib/config-registry";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";
import { DRAFT_WORDS } from "@/lib/draft-words";

const { agreeAndPayAction } = await import("@/app/pay/[orderId]/actions");
const { default: PayPage } = await import("@/app/pay/[orderId]/page");
const { processSolaNotice } = await import("@/lib/sola-notice");
const { payToken } = await import("@/lib/rental-terms");
const { renderToStaticMarkup } = await import("react-dom/server");

const st = async () => (await getSettings()) as unknown as Record<string, unknown>;
const set = async (k: string, v: unknown) => saveSetting(k as never, v as never, null, "test");
const WORDS = "A deposit of {deposit} confirms your order. The rest, {balance}, is due by {date}.";

let cat = 0;
let prod = 0;
let cust = 0;
async function mkOrder(totalCents: number, date: string, gid: number | null = null) {
  if (!cat) {
    cat = (await db.insert(schema.categories).values({ name: "Cat", sortOrder: 1 }).returning())[0].id;
    prod = (await db.insert(schema.products).values({ categoryId: cat, name: "Castle", priceCents: 10000, quantity: 50 }).returning())[0].id;
    cust = (await db.insert(schema.customers).values({ name: "Test", phone: "+18455550123" }).returning())[0].id;
  }
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", customerId: cust, eventDate: date, pickupDate: date, subtotalCents: totalCents, totalCents, paymentGroupId: gid, holdExpiresAt: new Date(Date.now() + 3_600_000) }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: prod, qty: 1, unitPriceCents: totalCents });
  if (!gid) await db.update(schema.orders).set({ paymentGroupId: o.id }).where(eq(schema.orders.id, o.id));
  return o.id;
}
const row = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const amountOf = () => (h.redirected ? new URL(h.redirected).searchParams.get("xAmount") : null);
const open = async (id: number) => renderToStaticMarkup((await PayPage({ params: Promise.resolve({ orderId: String(orderNumber(id)) }), searchParams: Promise.resolve({ t: payToken(id) }) })) as never);
const notice = (id: number, ref: string, amount: string) => ({ xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: `HU-${orderNumber(id)}`, xRefNum: ref, xAmount: amount, xAuthAmount: amount, xMaskedCardNumber: "4xxxxxxxxxxx1111" });
const starts = async () => (await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, BALANCE_LINK_STARTED))).length;

async function depositsOn() {
  await set("depositWords", WORDS);
  await set("depositKind", "percent");
  await set("depositValue", "50");
  await set("depositBalanceDaysBefore", "3");
  await set("depositOn", "yes");
}
/** A single-day order with its deposit paid: CONFIRMED, $150 of $300 paid. */
async function depositPaid(date: string, ref: string) {
  const id = await mkOrder(30000, date);
  await markPaid(id, 15000, "sola", ref);
  expect([(await row(id)).status, (await row(id)).paidCents]).toEqual(["CONFIRMED", 15000]);
  return id;
}

beforeEach(() => {
  h.emails.length = 0;
  h.texts.length = 0;
  h.redirected = "";
});

describe("the switch", () => {
  it("is Off by default, in Admin (Payments, Title Case) with its explanation, and the balance words wait as a draft", () => {
    expect(SETTING_DEFAULTS.depositBalanceByLink).toBe(false);
    const r = configDef("depositBalanceByLink")!;
    expect([r.label, r.group, r.type]).toEqual(["Balance After a Deposit Paid by the Payment Link", "Payments", "bool"]);
    const e = (CONFIG_EXPLANATIONS as Record<string, { what: string; where: string; ifChanged: string }>).depositBalanceByLink;
    expect(e.what && e.where && e.ifChanged).toBeTruthy();
    expect(DRAFT_WORDS.depositBalance.approvedKey).toBe("depositBalanceWords");
    expect(SETTING_DEFAULTS.depositBalanceWords).toBe("");
    expect(readFileSync("src/app/admin/(app)/owner-settings/deposit/page.tsx", "utf8")).toContain('id="depositBalance"');
  });
});

describe("Off (the default) = today", () => {
  it("a confirmed order with a balance: the link shows \"not waiting\" and the pay button refuses", async () => {
    await depositsOn();
    const id = await depositPaid("2027-06-10", "OFF-DEP");
    expect(balanceByLinkOn(await st())).toBe(false);
    expect(await linkBalance((await getPaymentGroup(id))!.orders, await st())).toBeNull();
    const html = await open(id);
    expect(h.redirected).toBe("");
    const notWaiting = (await import("@/lib/site-words")).siteWordsFrom((await getSettings()) as never).pay.notWaiting;
    expect(html).toContain(notWaiting);
    expect(html).not.toContain("<form");
    const r = await agreeAndPayAction(id, payToken(id), true);
    expect(r).toEqual({ error: "This order is not waiting for payment. Please call us." });
    expect(h.redirected).toBe("");
    expect(await starts()).toBe(0);
  });
});

describe("On, with deposits active", () => {
  it("On but deposits not active: nothing changes", async () => {
    await set("depositBalanceByLink", true);
    await set("depositOn", "no");
    const id = await mkOrder(30000, "2027-06-11");
    await markPaid(id, 15000, "sola", "NODEP");
    expect((await row(id)).status).toBe("NEEDS_ATTENTION"); // as today
    expect(await linkBalance((await getPaymentGroup(id))!.orders, await st())).toBeNull();
    await depositsOn();
  });

  it("the pay button builds Sola's card page for exactly the balance; no hold is set", async () => {
    const id = await depositPaid("2027-06-12", "ON-DEP");
    expect(balanceByLinkOn(await st())).toBe(true);
    const r = await agreeAndPayAction(id, payToken(id), true);
    expect(r).toBeUndefined();
    expect(amountOf()).toBe("150.00"); // the server's amount
    expect(h.redirected).toMatch(/hupuptest/);
    const o = await row(id);
    expect([o.status, o.holdExpiresAt]).toEqual(["CONFIRMED", null]);
    expect(holdEnded(o)).toBe(false); // the 10-minute hold never releases a confirmed order
    expect(await starts()).toBeGreaterThan(0);
  });

  it("the link page (no approved balance words) goes straight to the card page for the balance; nothing new is shown", async () => {
    const id = await depositPaid("2027-06-13", "PAGE-DEP");
    process.env.VERCEL_ENV = "production"; // the live site, Terms a draft: no review page (WB-52 "direct")
    try {
      const before = await starts();
      await open(id);
      expect(amountOf()).toBe("150.00");
      expect(await starts()).toBe(before + 1); // the notice will know which days it pays
      expect((await row(id)).holdExpiresAt).toBeNull();
    } finally {
      if (envBefore === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = envBefore;
    }
    expect(balanceWordsText(await st(), { paidCents: 15000, balanceCents: 15000, dueDate: "2027-06-10" })).toBeNull();
  });

  it("with the review page: the usual lines, Total Due = the balance, the usual pay button; no deposit words", async () => {
    await set("payReviewPageMode", "review");
    const id = await depositPaid("2027-06-14", "REV-DEP");
    const html = await open(id);
    expect(h.redirected).toBe("");
    expect(html).toMatch(/Total Due<\/span><span>\$150\.00/);
    expect(html).not.toContain("data-deposit-words"); // no approved balance words: no new line
    expect(html).not.toContain("A deposit of");
    // approved balance words: shown, filled in
    await set("depositBalanceWords", "Paid {paid}. Rest {balance} by {date}.");
    const html2 = await open(id);
    expect(html2).toContain("Paid $150.00. Rest $150.00 by Friday, June 11, 2027.");
    await set("depositBalanceWords", "");
    await set("payReviewPageMode", "direct");
  });

  it("the signed Sola notice records the balance: CONFIRMED, paid in full; the same notice again counts once", async () => {
    const id = await depositPaid("2027-06-15", "NOTE-DEP");
    await agreeAndPayAction(id, payToken(id), true);
    expect(amountOf()).toBe("150.00");
    const r1 = await processSolaNotice(notice(id, "BAL-1", "150.00"));
    expect(r1.status).toBe(200);
    let o = await row(id);
    expect([o.status, o.paidCents]).toEqual(["CONFIRMED", 30000]);
    expect(h.emails.filter((e) => /paid less|already paid in full/i.test(`${e.subject} ${e.text}`))).toHaveLength(0);
    await processSolaNotice(notice(id, "BAL-1", "150.00"));
    o = await row(id);
    expect([o.status, o.paidCents]).toEqual(["CONFIRMED", 30000]);
    const books = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id));
    expect(books.filter((b) => b.ref === "BAL-1")).toHaveLength(1);
    // paid in full: the link is closed, the action takes nothing more
    h.redirected = "";
    expect(await agreeAndPayAction(id, payToken(id), true)).toEqual({ error: "This order is not waiting for payment. Please call us." });
    expect(h.redirected).toBe("");
  });

  it("a group of several days: one card page for the group's balance; each day gets its own balance", async () => {
    const a = await mkOrder(20000, "2027-07-04");
    const b = await mkOrder(10000, "2027-07-05", a);
    await markGroupPaid(a, 15000, "sola", "GRP-DEP");
    expect([(await row(a)).status, (await row(a)).paidCents, (await row(b)).status, (await row(b)).paidCents]).toEqual(["CONFIRMED", 10000, "CONFIRMED", 5000]);
    await agreeAndPayAction(b, payToken(b), true);
    expect(amountOf()).toBe("150.00");
    await processSolaNotice(notice(a, "BAL-G", "150.00"));
    expect([(await row(a)).status, (await row(a)).paidCents, (await row(b)).status, (await row(b)).paidCents]).toEqual(["CONFIRMED", 20000, "CONFIRMED", 10000]);
    await processSolaNotice(notice(a, "BAL-G", "150.00")); // again: counted once
    expect([(await row(a)).paidCents, (await row(b)).paidCents]).toEqual([20000, 10000]);
    const books = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.ref, "BAL-G"));
    expect(books.reduce((n, x) => n + x.amountCents, 0)).toBe(15000);
  });

  it("nothing due: no balance, the action refuses; a confirmed balance with no deposit paid is not offered", async () => {
    const paid = await mkOrder(30000, "2027-07-10");
    await markPaid(paid, 30000, "sola", "FULL-1");
    expect(await linkBalance((await getPaymentGroup(paid))!.orders, await st())).toBeNull();
    expect(await agreeAndPayAction(paid, payToken(paid), true)).toEqual({ error: "This order is not waiting for payment. Please call us." });
    // staff added an item after a full payment: a balance, but no deposit (not this switch's case): as today
    await db.update(schema.orders).set({ totalCents: 35000, subtotalCents: 35000 }).where(eq(schema.orders.id, paid));
    expect(await linkBalance((await getPaymentGroup(paid))!.orders, await st())).toBeNull();
    expect(h.redirected).toBe("");
  });

  it("the preview guard still blocks it", async () => {
    const id = await depositPaid("2027-07-12", "PRE-DEP");
    process.env.VERCEL_ENV = "preview";
    await set("previewNoMoney", true);
    try {
      const r = await agreeAndPayAction(id, payToken(id), true);
      expect(r && "error" in r ? r.error : "").toMatch(/not available/i);
      expect(h.redirected).toBe("");
      const html = await open(id);
      expect(html).toContain("data-payment-unavailable");
      expect(h.redirected).toBe("");
    } finally {
      if (envBefore === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = envBefore;
      await set("previewNoMoney", false);
    }
    expect((await row(id)).paidCents).toBe(15000);
  });
});
