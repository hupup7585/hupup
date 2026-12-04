import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/* Payments, the parked items built around Abraham's open questions (Hark for Abraham, Dec 3, 2026: "It should work
   even they have questions"): A61, A65, A66, A84, A85, A97, A108, A109. Each Off by default = as today; new customer
   words are drafts (an empty approved copy shows or sends nothing). No card is charged, refunded or voided. */
const h = vi.hoisted(() => ({ role: "owner", emails: [] as { to: string; subject: string; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  requireAdmin: async () => ({ userId: null, role: h.role, name: "Staff" }),
  requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/payments-closed", () => ({ paymentsClosedLine: async () => null }));
vi.mock("@/lib/invoice-send", async (orig) => ({
  ...(await orig<typeof import("@/lib/invoice-send")>()),
  sendOrHoldInvoiceEmail: async (i: { to: string; subject: string; body: string }) => (h.emails.push(i), { held: null, sent: true }),
}));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true, emailed: false, message: "" }) }));

import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { clearSettingsCache, getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { moreAction } from "@/app/admin/(app)/payments/more/actions";
import { createBookingAction } from "@/app/admin/(app)/pos/actions";
import { recordPaymentAction } from "@/app/admin/(app)/orders/actions";
import { payGiftCardAction } from "@/app/pay/[orderId]/actions";
import { payToken } from "@/lib/rental-terms";
import { linkChargeCents, planDay } from "@/lib/deposit-rules";
import { payLinkMethods } from "@/lib/payment-methods";
import { orderPolicy } from "@/lib/payment-policies";
import { listServices } from "@/lib/order-services";

const set = async (k: string, v: unknown) => {
  await saveSetting(k as never, v as never, null, "test");
  clearSettingsCache();
};
const st = async () => (await getSettings()) as unknown as Record<string, unknown>;
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const SWITCHES = ["depositPerOrderOn", "paymentPolicyPerOrderOn", "offlineReceiptOn", "cashPerOrderOn", "giftCardPayPageOn", "damageWaiverGiveBackOn", "orderTipsOn"];

let A = 0;
let B = 0;
let C = 0;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-03T21:00:00Z"));
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET ??= "test-secret-for-pay-links-0123456789";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const p = (await db.insert(schema.products).values({ categoryId: c.id, name: "Royal Castle", priceCents: 20000, quantity: 20, active: true }).returning())[0].id;
  const mk = async (date: string, email = "", phone = "845-555-0166") => {
    const r = await createBookingAction({ name: "Sara Klein", email, deliveryTime: "", notes: "", termsVia: "phone", amountPaid: "", phone, address: "4 Garfield Road, Kiryas Joel, NY 10950", date, items: { [p]: 1 }, payment: "later" } as Parameters<typeof createBookingAction>[0]);
    const id = Number((r as { orderId?: number }).orderId ?? 0);
    await db.update(schema.orders).set({ status: "PENDING_PAYMENT" }).where(eq(schema.orders.id, id));
    return id;
  };
  A = await mk("2026-12-16", "sara@example.com");
  B = await mk("2026-12-17", "", "845-555-0167");
  C = await mk("2026-12-18", "", "845-555-0168");
});
afterAll(() => vi.useRealTimers());

describe("Off = today", () => {
  it("every switch is Off and every approved word is empty by default", () => {
    for (const k of SWITCHES) expect((SETTING_DEFAULTS as Record<string, unknown>)[k], k).toBe(false);
    for (const k of ["offlineReceiptSubject", "offlineReceiptWords", "giftCardPayPageWords", "tipLineName"]) expect((SETTING_DEFAULTS as Record<string, unknown>)[k], k).toBe("");
  });
  it("every tool is refused while Off; nothing changes on the order", async () => {
    for (const [t, f] of [["orderDeposit", { amount: "25" }], ["orderPolicy", { policyId: "" }], ["cashHidden", { hidden: "yes" }], ["waiverGiveBack", {}], ["tipAdd", { amount: "5" }]] as [string, Record<string, string>][]) {
      const r = await moreAction(t, { orderId: String(A), ...f });
      expect(r.ok, t).toBe(false);
      expect(r.message, t).toContain("switched off");
    }
    const o = await order(A);
    expect(o.depositOverrideCents ?? null).toBeNull();
    expect(o.cashHidden).toBe(false);
  });
  it("A84: recording cash sends no receipt while Off", async () => {
    expect((await recordPaymentAction(C, "10.00", "cash")).ok).toBe(true);
    expect(h.emails.length).toBe(0);
  });
  it("A97: the gift card action refuses while Off", async () => {
    expect((await payGiftCardAction(A, payToken(A), "ABCD-EFGH-JKLM", "")).ok).toBe(false);
  });
});

describe("A61 deposit for one order", () => {
  it("the Owner's own deposit is what the link asks while deposits and the switch are On", async () => {
    await set("depositOn", "yes");
    await set("depositWords", "Deposit {deposit} now, {balance} by {date}.");
    await set("depositKind", "percent");
    await set("depositValue", "50");
    await set("depositPerOrderOn", true);
    expect((await moreAction("orderDeposit", { orderId: String(B), amount: "500.00" })).ok).toBe(false); // above the total
    expect((await moreAction("orderDeposit", { orderId: String(B), amount: "40.00" })).ok).toBe(true);
    const o = await order(B);
    const day = { order: o };
    expect(linkChargeCents([day], o.totalCents!, await st())).toBe(4000);
    await set("depositPerOrderOn", false);
    expect(linkChargeCents([day], o.totalCents!, await st())).toBe(Math.round(o.totalCents! / 2)); // as today: 50%
    await set("depositPerOrderOn", true);
    expect(planDay(o).override).toBe(4000);
    await set("depositKind", "perItem");
    expect(linkChargeCents([day], o.totalCents!, await st())).toBe(4000); // per item kind: the order's own deposit too
    await set("depositKind", "percent");
  });
  it("a payment of the order's own deposit confirms it", async () => {
    expect((await recordPaymentAction(B, "40.00", "cash")).ok).toBe(true);
    expect((await order(B)).status).toBe("CONFIRMED");
  });
  it("only the Owner sets it; empty goes back to the usual rule", async () => {
    h.role = "secretary";
    expect((await moreAction("orderDeposit", { orderId: String(A), amount: "10" })).ok).toBe(false);
    h.role = "owner";
    expect((await moreAction("orderDeposit", { orderId: String(B), amount: "" })).ok).toBe(true);
    expect((await order(B)).depositOverrideCents ?? null).toBeNull();
    await set("depositOn", "no");
  });
});

describe("A65/A66 payment policy for one order", () => {
  it("an order's own policy comes before the customer's only while the switch is On; a new policy is made from the order", async () => {
    await set("paymentPoliciesOn", true);
    expect((await moreAction("policyAdd", { orderId: String(A), name: "Net 30", kind: "net", netDays: "30" })).ok).toBe(true);
    expect((await moreAction("policyAdd", { name: "Half Down", kind: "percent", value: "50" })).ok).toBe(true);
    const list = JSON.parse(String((await st()).paymentPolicies)) as { id: string; name: string }[];
    const net = list.find((p) => p.name === "Net 30")!.id;
    const half = list.find((p) => p.name === "Half Down")!.id;
    const cust = (await order(A)).customerId!;
    expect((await moreAction("customerPolicy", { customerId: String(cust), policyId: half })).ok).toBe(true);
    expect((await moreAction("orderPolicy", { orderId: String(A), policyId: net })).message).toContain("switched off");
    await set("paymentPolicyPerOrderOn", true);
    expect((await moreAction("orderPolicy", { orderId: String(A), policyId: net })).ok).toBe(true);
    expect((await orderPolicy(A))?.policy.name).toBe("Net 30");
    await set("paymentPolicyPerOrderOn", false);
    expect((await orderPolicy(A))?.policy.name).toBe("Half Down"); // Off: the customer's, as before
    await set("paymentPolicyPerOrderOn", true);
    expect((await moreAction("orderPolicy", { orderId: String(A), policyId: "nope" })).ok).toBe(false);
  });
});

describe("A84 receipt for a hand payment", () => {
  it("needs the switch and both approved words; a draft never counts; the payment is kept either way", async () => {
    await set("offlineReceiptOn", true);
    await set("offlineReceiptSubjectDraft", "Payment received for {order}");
    await set("offlineReceiptWordsDraft", "We received {amount} by {method}.");
    expect((await recordPaymentAction(A, "5.00", "cash")).ok).toBe(true);
    expect(h.emails.length).toBe(0);
    await set("offlineReceiptSubject", "Payment received for {order}");
    await set("offlineReceiptWords", "We received {amount} by {method}. Balance {balance}.");
    expect((await recordPaymentAction(A, "6.00", "check", undefined, "1001")).ok).toBe(true);
    expect(h.emails.length).toBe(1);
    expect(h.emails[0].to).toBe("sara@example.com");
    expect(h.emails[0].body).toContain("$6.00 by Check");
    expect(h.emails[0].subject).not.toContain("{order}");
  });
  it("no email address: nothing sent, the payment recorded", async () => {
    const before = (await order(C)).paidCents;
    expect((await recordPaymentAction(C, "1.00", "cash")).ok).toBe(true);
    expect((await order(C)).paidCents).toBe(before + 100);
    expect(h.emails.length).toBe(1);
  });
  it("audit: a split payment sends one receipt for all its parts, not one per part", async () => {
    await set("splitPaymentOn", true);
    const r = await moreAction("splitPayment", { orderId: String(A), method1: "cash", amount1: "2.00", method2: "check", amount2: "3.00", ref2: "1002" });
    expect(r.ok, r.message).toBe(true);
    expect(h.emails.length).toBe(2);
    expect(h.emails[1].body).toContain("$5.00 by Cash, Check");
    await set("splitPaymentOn", false);
  });
});

describe("A85 cash on one order", () => {
  it("hides cash on the marked order's payment page only while the switch is On", async () => {
    const list = JSON.stringify([{ key: "mcod", name: "Cash on Delivery", on: true, shows: ["payLink"], instructions: "Pay the driver." }, { key: "mvenmo", name: "Venmo", on: true, shows: ["payLink"], instructions: "Send it." }]);
    const s = { paymentMethodList: list, payLinkOwnMethodsOn: true };
    expect(payLinkMethods(s, { cashHidden: true }).map((m) => m.name)).toEqual(["Cash on Delivery", "Venmo"]); // switch Off
    expect(payLinkMethods({ ...s, cashPerOrderOn: true }, { cashHidden: true }).map((m) => m.name)).toEqual(["Venmo"]);
    expect(payLinkMethods({ ...s, cashPerOrderOn: true }, { cashHidden: false }).map((m) => m.name)).toEqual(["Cash on Delivery", "Venmo"]);
    await set("cashPerOrderOn", true);
    expect((await moreAction("cashHidden", { orderId: String(A), hidden: "yes" })).ok).toBe(true);
    expect((await order(A)).cashHidden).toBe(true);
    expect(readFileSync("src/app/pay/[orderId]/page.tsx", "utf8")).toContain("payLinkMethods(st as never, { cashHidden:");
  });
});

describe("A97 gift card on the payment page", () => {
  it("needs Gift Cards, the switch and approved words; pays part of the balance; wrong codes are counted and locked", async () => {
    await set("giftCardsOn", true);
    await set("giftCardPayPageOn", true);
    expect((await payGiftCardAction(C, payToken(C), "X", "")).ok).toBe(false); // words not approved
    await set("giftCardPayPageWords", "Have a gift card? Type its code.");
    expect((await payGiftCardAction(C, payToken(C), "X", "")).ok).toBe(false); // the result lines are not approved yet
    await set("giftCardPayPageDone", "{amount} from your gift card was applied.");
    await set("giftCardPayPageNo", "That gift card could not be used.");
    expect((await moreAction("giftIssue", { amount: "30.00" })).ok).toBe(true);
    const [g] = await db.select().from(schema.giftCards);
    expect((await payGiftCardAction(C, "bad-token", g.code, "10")).ok).toBe(false);
    await db.update(schema.orders).set({ status: "PENDING_PAYMENT" }).where(eq(schema.orders.id, C)); // waiting for payment
    const before = (await order(C)).paidCents;
    const r = await payGiftCardAction(C, payToken(C), g.code, "10.00");
    expect(r.message).toContain("applied");
    expect((await order(C)).paidCents).toBe(before + 1000);
    expect((await db.select().from(schema.giftCards).where(eq(schema.giftCards.id, g.id)))[0].balanceCents).toBe(2000);
    for (let i = 0; i < 5; i++) expect((await payGiftCardAction(C, payToken(C), "WRONG-CODE-0000", "1")).ok).toBe(false);
    const locked = await payGiftCardAction(C, payToken(C), g.code, "1.00");
    expect(locked.ok).toBe(false);
    expect(locked.message).toBe("That gift card could not be used.");
    expect((await db.select().from(schema.giftCards).where(eq(schema.giftCards.id, g.id)))[0].balanceCents).toBe(2000);
  });
  it("the box is on the page only through giftCardBoxWords", () => {
    expect(readFileSync("src/app/pay/[orderId]/page.tsx", "utf8")).toContain("giftCardBoxWords(");
  });
});

describe("A108 give back the damage waiver", () => {
  it("adds a discount of the waiver's amount once (Owner); nothing refunded", async () => {
    await set("damageWaiverLineName", "Damage Waiver");
    const { addService } = await import("@/lib/order-services");
    await addService(B, { name: "Damage Waiver", amount: "16.00", taxable: true }, null);
    await addService(C, { name: "Damage Waiver", amount: "10.00", taxable: false }, null);
    const total = (await order(B)).totalCents!;
    const taxOn1600 = Math.round((1600 * Number((await order(B)).taxPercent)) / 100);
    expect((await moreAction("waiverGiveBack", { orderId: String(B) })).message).toContain("switched off");
    await set("damageWaiverGiveBackOn", true);
    h.role = "secretary";
    expect((await moreAction("waiverGiveBack", { orderId: String(B) })).ok).toBe(false);
    h.role = "owner";
    const r = await moreAction("waiverGiveBack", { orderId: String(B) });
    expect(r.message).toContain("$16.00");
    expect(r.ok).toBe(true);
    expect((await order(B)).totalCents).toBe(total - 1600 - taxOn1600); // taxed line: the discount takes its tax off too
    expect((await moreAction("waiverGiveBack", { orderId: String(B) })).ok).toBe(false);
    const totalC = (await order(C)).totalCents!;
    expect((await moreAction("waiverGiveBack", { orderId: String(C) })).ok).toBe(true); // untaxed line: taken off
    expect((await order(C)).totalCents).toBe(totalC - 1000);
    expect((await moreAction("waiverGiveBack", { orderId: String(A) })).ok).toBe(false); // no waiver line
  });
});

describe("A109 tip line", () => {
  it("needs the approved line name; adds a line with no tax", async () => {
    await set("orderTipsOn", true);
    await set("tipLineNameDraft", "Tip");
    expect((await moreAction("tipAdd", { orderId: String(A), amount: "5.00" })).ok).toBe(false);
    await set("tipLineName", "Tip");
    expect((await moreAction("tipAdd", { orderId: String(A), amount: "0" })).ok).toBe(false);
    expect((await moreAction("tipAdd", { orderId: String(A), amount: "5.00" })).ok).toBe(true);
    const line = (await listServices(A)).find((s) => s.name === "Tip");
    expect(line?.amountCents).toBe(500);
    expect(line?.taxable).toBe(false);
  });
});

describe("records", () => {
  it("every change is in the audit log", async () => {
    const rows = (await db.select({ a: schema.auditLog.action }).from(schema.auditLog)).map((r) => r.a);
    for (const a of ["order.deposit_override", "order.payment_policy", "order.cash_hidden", "order.offline_receipt", "order.waiver_given_back", "order.service_added"]) expect(rows, a).toContain(a);
  });
});
