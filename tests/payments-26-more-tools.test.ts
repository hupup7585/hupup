import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/* Payments, Abraham's approved list of 26 (Dec 3, 2026, 2:52 PM ET): the More Payment Tools (Payments page and the
   order page panel). Every tool is Off to start and refused while Off (the system as today); Owner-only tools refuse
   other roles. Nothing charges, refunds or voids a card or sends anything to a customer. In-memory database only. */
const h = vi.hoisted(() => ({ role: "owner" }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  requireAdmin: async () => ({ userId: null, role: h.role, name: h.role === "owner" ? "Owner" : "Staff" }),
  requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }),
  currentStaff: async () => ({ userId: null, role: h.role, name: "Staff" }),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
const sent = vi.hoisted(() => ({ n: 0 }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async () => ((sent.n++), { sent: true }),
  sendEmail: async () => ((sent.n++), { sent: true }),
  sendOrderText: async () => ((sent.n++), { texted: true, emailed: false, message: "" }),
}));

import { db, schema } from "@/lib/db";
import { eq, sql } from "drizzle-orm";
import { clearSettingsCache, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { moreAction } from "@/app/admin/(app)/payments/more/actions";
import { createBookingAction } from "@/app/admin/(app)/pos/actions";
import { customerStatement, statementCsv, checkSplit } from "@/lib/combined-billing";
import { perItemDeposit } from "@/lib/deposit-rules";

const set = async (k: string, v: unknown) => {
  await saveSetting(k as never, v as never, null, "test");
  clearSettingsCache();
};
const SWITCHES = ["paymentPoliciesOn", "depositPerItemOn", "securityDepositOn", "poNumberOn", "splitPaymentOn", "giftCardsOn", "loyaltyOn", "postEventChargesOn", "combinedBillingOn", "monthlyBillingOn"];

let productId = 0;
let orderId = 0;
let order2 = 0;
let customerId = 0;
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-03T21:00:00Z"));
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  productId = (await db.insert(schema.products).values({ categoryId: c.id, name: "Royal Castle", priceCents: 20000, quantity: 20, active: true }).returning())[0].id;
  const mk = async (date: string) => {
    const r = await createBookingAction({ name: "Sara Klein", email: "", deliveryTime: "", notes: "", termsVia: "phone", amountPaid: "", phone: "845-555-0177", address: "4 Garfield Road, Kiryas Joel, NY 10950", date, items: { [productId]: 1 }, payment: "later" } as Parameters<typeof createBookingAction>[0]);
    const id = Number((r as { orderId?: number }).orderId ?? 0);
    await db.update(schema.orders).set({ status: "PENDING_PAYMENT" }).where(eq(schema.orders.id, id)); // waiting for payment
    return id;
  };
  orderId = await mk("2026-12-16");
  order2 = await mk("2026-12-23");
  customerId = (await order(orderId)).customerId!;
  expect((await order(orderId)).status).not.toBe("CONFIRMED");
  expect((await order(order2)).status).not.toBe("CONFIRMED");
});
afterAll(() => vi.useRealTimers());

describe("Off = today", () => {
  it("every switch is Off by default", () => {
    for (const k of SWITCHES) expect((SETTING_DEFAULTS as Record<string, unknown>)[k], k).toBe(false);
  });
  it("every tool is refused while its switch is Off, and nothing is written", async () => {
    const before = (await db.execute(sql`SELECT count(*)::int AS n FROM audit_log`)).rows[0] as { n: number };
    const tools: [string, Record<string, string>][] = [
      ["policyAdd", { name: "Schools", kind: "none" }], ["customerPolicy", { customerId: String(customerId), policyId: "schools" }], ["confirmOnPolicy", { orderId: String(orderId) }],
      ["itemDeposit", { productId: String(productId), amount: "25" }], ["securityTake", { orderId: String(orderId), amount: "100", way: "cash" }], ["poNumber", { orderId: String(orderId), po: "PO-1" }],
      ["splitPayment", { orderId: String(orderId), method1: "cash", amount1: "10", method2: "check", amount2: "10" }], ["giftIssue", { amount: "50" }], ["giftUse", { orderId: String(orderId), code: "X", amount: "5" }],
      ["loyaltyAdd", { customerId: String(customerId), points: "10" }], ["chargePropose", { orderId: String(orderId), kind: "damage", amount: "20", note: "x" }],
    ];
    for (const [t, f] of tools) {
      const r = await moreAction(t, f);
      expect(r.ok, t).toBe(false);
      expect(r.message, t).toContain("switched off");
    }
    const after = (await db.execute(sql`SELECT count(*)::int AS n FROM audit_log`)).rows[0] as { n: number };
    expect(after.n).toBe(before.n);
    expect((await order(orderId)).paidCents).toBe(0);
    expect(sent.n).toBe(0);
  });
  it("the order page panel shows nothing while every switch is Off", async () => {
    const { default: Panel } = await import("@/app/admin/(app)/orders/[id]/MorePaymentPanel");
    const o = await order(orderId);
    const out = await Panel({ o: { ...o, eventDate: String(o.eventDate) }, st: { ...SETTING_DEFAULTS } as never, role: "owner", due: 20000, methods: [] });
    expect(out).toBeNull();
  });
  it("an unknown tool is refused", async () => {
    expect((await moreAction("refundAll", {})).ok).toBe(false);
  });
});

describe("A63/A67/A68/A73/A60 payment policies", () => {
  it("Owner adds a policy, gives it to a customer, and confirms on it with nothing charged", async () => {
    await set("paymentPoliciesOn", true);
    expect((await moreAction("policyAdd", { name: "Schools Net 30", kind: "net", netDays: "30" })).ok).toBe(true);
    clearSettingsCache();
    const id = JSON.parse(String((await (await import("@/lib/settings")).getSettings() as unknown as Record<string, unknown>).paymentPolicies))[0].id as string;
    expect((await moreAction("customerPolicy", { customerId: String(customerId), policyId: id })).ok).toBe(true);
    h.role = "staff";
    expect((await moreAction("confirmOnPolicy", { orderId: String(orderId) })).ok).toBe(false);
    h.role = "owner";
    const r = await moreAction("confirmOnPolicy", { orderId: String(orderId) });
    expect(r.message).toContain("Confirmed");
    expect(r.ok).toBe(true);
    const o = await order(orderId);
    expect(o.status).toBe("CONFIRMED");
    expect(o.paidCents).toBe(0);
    expect(sent.n).toBe(0);
  });
  it("a policy a customer still has cannot be deleted; others cannot change policies", async () => {
    clearSettingsCache();
    const id = JSON.parse(String((await (await import("@/lib/settings")).getSettings() as unknown as Record<string, unknown>).paymentPolicies))[0].id as string;
    expect((await moreAction("policyDelete", { id })).ok).toBe(false);
    h.role = "secretary";
    expect((await moreAction("policyAdd", { name: "X", kind: "none" })).message).toContain("Only the Owner");
    h.role = "owner";
  });
  it("a deposit policy does not confirm without payment", async () => {
    expect((await moreAction("policyAdd", { name: "Half Down", kind: "percent", value: "50" })).ok).toBe(true);
    clearSettingsCache();
    const list = JSON.parse(String((await (await import("@/lib/settings")).getSettings() as unknown as Record<string, unknown>).paymentPolicies)) as { id: string; name: string }[];
    await moreAction("customerPolicy", { customerId: String(customerId), policyId: list.find((p) => p.name === "Half Down")!.id });
    const r = await moreAction("confirmOnPolicy", { orderId: String(order2) });
    expect(r.ok).toBe(false);
    expect((await order(order2)).status).not.toBe("CONFIRMED");
    await moreAction("customerPolicy", { customerId: String(customerId), policyId: "" });
  });
});

describe("A57 per-item deposit", () => {
  it("Owner saves an item's deposit; the order's per-item deposit is quantity x deposit, never more than owed", async () => {
    await set("depositPerItemOn", true);
    expect((await moreAction("itemDeposit", { productId: String(productId), amount: "25.00" })).ok).toBe(true);
    expect(await perItemDeposit(order2, 20000)).toBe(2500);
    expect(await perItemDeposit(order2, 1000)).toBe(1000);
    expect((await moreAction("itemDeposit", { productId: String(productId), amount: "abc" })).ok).toBe(false);
    expect((await moreAction("itemDeposit", { productId: String(productId), amount: "" })).ok).toBe(true);
    expect(await perItemDeposit(order2, 20000)).toBeNull();
  });
});

describe("A58/A59 security deposit (records only)", () => {
  it("records one held deposit, refuses a second, returns part with a reason", async () => {
    await set("securityDepositOn", true);
    expect((await moreAction("securityTake", { orderId: String(order2), amount: "150", way: "cash" })).ok).toBe(true);
    expect((await moreAction("securityTake", { orderId: String(order2), amount: "150", way: "cash" })).ok).toBe(false);
    const [d] = await db.select().from(schema.securityDeposits).where(eq(schema.securityDeposits.orderId, order2));
    expect((await moreAction("securityDecide", { id: String(d.id), kept: "40" })).ok).toBe(false); // needs a reason
    expect((await moreAction("securityDecide", { id: String(d.id), kept: "200", reason: "x" })).ok).toBe(false); // more than taken
    const r = await moreAction("securityDecide", { id: String(d.id), kept: "40", reason: "Torn net" });
    expect(r.ok).toBe(true);
    const [after] = await db.select().from(schema.securityDeposits).where(eq(schema.securityDeposits.id, d.id));
    expect(after.status).toBe("kept");
    expect(after.keptCents).toBe(4000);
    expect((await order(order2)).paidCents).toBe(0); // never counted as a payment
  });
  it("a driver cannot record a security deposit", async () => {
    h.role = "driver";
    expect((await moreAction("securityTake", { orderId: String(orderId), amount: "10", way: "cash" })).ok).toBe(false);
    h.role = "owner";
    // audit: a double click records one held deposit
    const two = await Promise.all([1, 2].map(() => moreAction("securityTake", { orderId: String(orderId), amount: "10", way: "cash" })));
    expect(two.filter((x) => x.ok).length).toBe(1);
    expect((await db.select().from(schema.securityDeposits).where(eq(schema.securityDeposits.orderId, orderId))).length).toBe(1);
  });
});

describe("A74 PO number", () => {
  it("saves and clears the PO number; refuses odd characters", async () => {
    await set("poNumberOn", true);
    expect((await moreAction("poNumber", { orderId: String(order2), po: "PO 4471-B" })).ok).toBe(true);
    expect((await order(order2)).poNumber).toBe("PO 4471-B");
    expect((await moreAction("poNumber", { orderId: String(order2), po: "<script>" })).ok).toBe(false);
    expect((await moreAction("poNumber", { orderId: String(order2), po: "" })).ok).toBe(true);
    expect((await order(order2)).poNumber ?? null).toBeNull();
  });
});

describe("A92 split payment", () => {
  it("checks the parts before anything is recorded", () => {
    expect(checkSplit([{ method: "cash", cents: 100 }], 500)).toContain("2 to 4");
    expect(checkSplit([{ method: "cash", cents: 400 }, { method: "check", cents: 200 }], 500)).toContain("more than");
    expect(checkSplit([{ method: "cash", cents: 300 }, { method: "check", cents: 200 }], 500)).toBeNull();
    expect(checkSplit([{ method: "check", cents: 200 }, { method: "check", cents: 200 }], 500)).toContain("same way and amount");
  });
  it("records each part as a usual payment; more than due is refused with nothing recorded", async () => {
    await set("splitPaymentOn", true);
    const due = (await order(order2)).totalCents!;
    const over = await moreAction("splitPayment", { orderId: String(order2), method1: "cash", amount1: (due / 100).toFixed(2), method2: "check", amount2: "1.00", ref2: "101" });
    expect(over.ok).toBe(false);
    expect((await order(order2)).paidCents).toBe(0);
    const r = await moreAction("splitPayment", { orderId: String(order2), method1: "cash", amount1: "30.00", method2: "check", amount2: "20.00", ref2: "102" });
    expect(r.message).toContain("Part 2");
    expect(r.ok).toBe(true);
    expect((await order(order2)).paidCents).toBe(5000);
  });
});

describe("A98/A99/A215 gift cards", () => {
  it("Owner issues, uses on an order (recorded as a payment), never below zero, and voids", async () => {
    await set("giftCardsOn", true);
    const iss = (await moreAction("giftIssue", { amount: "40.00" })) as { ok: boolean; message: string };
    expect(iss.ok).toBe(true);
    const [g] = await db.select().from(schema.giftCards).orderBy(schema.giftCards.id);
    const paid = (await order(order2)).paidCents;
    const use = await moreAction("giftUse", { orderId: String(order2), code: g.code, amount: "15.00" });
    expect(use.ok).toBe(true);
    expect((await order(order2)).paidCents).toBe(paid + 1500);
    expect((await db.select().from(schema.giftCards).where(eq(schema.giftCards.id, g.id)))[0].balanceCents).toBe(2500);
    expect((await moreAction("giftUse", { orderId: String(order2), code: g.code, amount: "30.00" })).ok).toBe(false);
    expect((await db.select().from(schema.giftCards).where(eq(schema.giftCards.id, g.id)))[0].balanceCents).toBe(2500);
    h.role = "secretary";
    expect((await moreAction("giftUse", { orderId: String(order2), code: g.code, amount: "1.00" })).message).toContain("Only the Owner");
    h.role = "owner";
    expect((await moreAction("giftVoid", { code: g.code, reason: "Lost" })).ok).toBe(true);
    expect((await moreAction("giftUse", { orderId: String(order2), code: g.code, amount: "1.00" })).ok).toBe(false);
  });
  it("a refused payment puts the gift card's balance back", async () => {
    await moreAction("giftIssue", { amount: "10.00" });
    const g = (await db.select().from(schema.giftCards).orderBy(schema.giftCards.id)).at(-1)!;
    // a crafted order id: the card is not touched
    expect((await moreAction("giftUse", { orderId: "999999", code: g.code, amount: "5.00" })).ok).toBe(false);
    expect((await db.select().from(schema.giftCards).where(eq(schema.giftCards.id, g.id)))[0].balanceCents).toBe(1000);
  });
});

describe("A101 loyalty points", () => {
  it("adds points for a paid order once; staff can add or take off with a reason", async () => {
    await set("loyaltyOn", true);
    const r = await moreAction("loyaltyEarn", { orderId: String(order2) });
    expect(r.ok).toBe(true);
    expect((await moreAction("loyaltyEarn", { orderId: String(order2) })).ok).toBe(false);
    // Admin audit (Dec 4, 2026): the points note shows the order number staff see, never the internal id
    const { orderNumber } = await import("@/lib/order-number");
    const [note] = (await db.execute(sql`SELECT note FROM loyalty_entries WHERE order_id = ${order2} AND points > 0 ORDER BY id LIMIT 1`)).rows as { note: string }[];
    expect(note.note).toBe(`Order number ${orderNumber(order2)}`);
    expect(note.note).not.toBe(`Order ${order2}`);
    expect(readFileSync("src/app/admin/(app)/payments/more/page.tsx", "utf8")).toContain(">Order number {orderNumber(c.orderId)}</Link>");
    // audit: paid more later (the balance after the deposit): only the points not yet added; twice at once adds them once
    const earned = async () => Number(((await db.execute(sql`SELECT COALESCE(SUM(points),0)::int AS p FROM loyalty_entries WHERE order_id = ${order2} AND points > 0`)).rows[0] as { p: number }).p);
    const before = await earned();
    const [o2] = await db.select().from(schema.orders).where(eq(schema.orders.id, order2));
    await db.update(schema.orders).set({ paidCents: o2.paidCents + 1000 }).where(eq(schema.orders.id, order2));
    const both = await Promise.all([moreAction("loyaltyEarn", { orderId: String(order2) }), moreAction("loyaltyEarn", { orderId: String(order2) })]);
    expect(both.filter((x) => x.ok).length).toBe(1);
    expect(await earned()).toBe(before + 10);
    expect((await moreAction("loyaltyAdd", { customerId: String(customerId), points: "-5", note: "Correction" })).ok).toBe(true);
    h.role = "driver";
    expect((await moreAction("loyaltyAdd", { customerId: String(customerId), points: "5", note: "x" })).ok).toBe(false);
    h.role = "owner";
  });
});

describe("CR-B07/CR-B70/A106 charges after the event", () => {
  it("staff propose; the Owner approves (added to the order as a service) or turns down; nothing is charged", async () => {
    await set("postEventChargesOn", true);
    h.role = "secretary";
    expect((await moreAction("chargePropose", { orderId: String(order2), kind: "damage", item: "Royal Castle", amount: "35.00", note: "Torn net" })).ok).toBe(true);
    const [c] = await db.select().from(schema.postEventCharges).where(eq(schema.postEventCharges.orderId, order2));
    expect((await moreAction("chargeDecide", { id: String(c.id), approve: "yes" })).ok).toBe(false); // Owner only
    h.role = "owner";
    const before = (await order(order2)).paidCents;
    expect((await moreAction("chargeDecide", { id: String(c.id), approve: "yes", orderId: String(order2) })).ok).toBe(true);
    expect((await moreAction("chargeDecide", { id: String(c.id), approve: "no", reason: "x" })).ok).toBe(false); // decided once
    expect((await db.select().from(schema.postEventCharges).where(eq(schema.postEventCharges.id, c.id)))[0].status).toBe("approved");
    expect((await order(order2)).paidCents).toBe(before);
    expect(sent.n).toBe(0);
  });
});

describe("A102/A103/A104/CR-B68 statements", () => {
  it("lists the customer's open balances (or one month) and downloads as CSV", async () => {
    const s = await customerStatement(customerId);
    expect(s?.lines.length).toBeGreaterThan(0);
    expect(s!.dueCents).toBe(s!.lines.reduce((n, l) => n + l.dueCents, 0));
    expect(statementCsv(s!).split("\n")[0]).toContain("Order");
    expect(await customerStatement(customerId, "2026-13")).toBeNull();
    const m = await customerStatement(customerId, "2026-12");
    expect(m?.lines.length).toBe(2);
  });
  it("the download is refused while both billing switches are Off, and for drivers", async () => {
    const { GET } = await import("@/app/api/admin/statement/route");
    expect((await GET(new Request(`https://x/api/admin/statement?customer=${customerId}`))).status).toBe(404);
    await set("combinedBillingOn", true);
    expect((await GET(new Request(`https://x/api/admin/statement?customer=${customerId}`))).status).toBe(200);
    h.role = "driver";
    expect((await GET(new Request(`https://x/api/admin/statement?customer=${customerId}`))).status).toBe(403);
    h.role = "owner";
  });
});

describe("records", () => {
  it("every change leaves an audit record (the O26 audit sweep counts on it)", async () => {
    const acts = ((await db.execute(sql`SELECT DISTINCT action FROM audit_log`)).rows as { action: string }[]).map((r) => r.action);
    for (const a of ["settings.payment_policies", "product.deposit", "order.security_deposit_taken", "order.security_deposit_decided", "gift_card.issued", "gift_card.used", "gift_card.voided", "customer.loyalty_points"]) expect(acts, a).toContain(a);
    expect(acts.some((a) => a.startsWith("order.post_event"))).toBe(true);
    expect(acts.some((a) => /po/i.test(a))).toBe(true);
    expect(acts.some((a) => /policy/i.test(a))).toBe(true);
  });
});

describe("pages", () => {
  it("the More Payment Tools page and the order panel each check their switches; the reminder page has the A45 text draft", () => {
    const page = readFileSync("src/app/admin/(app)/payments/more/page.tsx", "utf8");
    for (const s of ["policiesOn", "depositPerItemOn", "giftCardsOn", "postEventChargesOn", "combinedBillingOn", "invoicePoLabel", "combinedSummaryTitle"]) expect(page).toContain(s);
    const panel = readFileSync("src/app/admin/(app)/orders/[id]/MorePaymentPanel.tsx", "utf8");
    expect(panel).toContain("if (!parts.length) return null;");
    expect(readFileSync("src/app/admin/(app)/owner-settings/payment-reminders/page.tsx", "utf8")).toContain('id="paymentReminderText"');
  });
});

describe("A45 reminder texts, A86 hide cash, A74 invoice line (Off = today; words wait for Abraham)", () => {
  it("A45: no text unless the switch is On and the words are approved (a draft never counts)", async () => {
    const { reminderTextWords } = await import("@/lib/payment-reminders");
    expect(reminderTextWords({})).toBe("");
    expect(reminderTextWords({ paymentReminderTextsOn: false, paymentReminderTextWords: "Balance {balance} due {date}" })).toBe("");
    expect(reminderTextWords({ paymentReminderTextsOn: true, paymentReminderTextWordsDraft: "Draft only" })).toBe("");
    expect(reminderTextWords({ paymentReminderTextsOn: true, paymentReminderTextWords: "Balance {balance} due {date}" })).toBe("Balance {balance} due {date}");
  });
  it("A86: hiding cash leaves out only cash methods on the pay page", async () => {
    const { payLinkMethods } = await import("@/lib/payment-methods");
    const list = JSON.stringify([
      { key: "mcod", name: "Cash on Delivery", on: true, shows: ["payLink"], instructions: "Pay the driver in cash." },
      { key: "mvenmo", name: "Venmo", on: true, shows: ["payLink"], instructions: "Send to @example." },
    ]);
    const names = (s: Record<string, unknown>) => payLinkMethods({ paymentMethodList: list, payLinkOwnMethodsOn: true, ...s }).map((m) => m.name);
    expect(names({})).toEqual(["Cash on Delivery", "Venmo"]);
    expect(names({ hideCashInstructions: false })).toEqual(["Cash on Delivery", "Venmo"]);
    expect(names({ hideCashInstructions: true })).toEqual(["Venmo"]);
  });
  it("A74: the invoice PO line needs the switch, approved words and a number", async () => {
    const { poInvoiceLine } = await import("@/lib/po-number");
    expect(poInvoiceLine({ poNumberOn: false, invoicePoLabel: "PO number: {po}" }, "4471")).toBeNull();
    expect(poInvoiceLine({ poNumberOn: true, invoicePoLabelDraft: "PO number: {po}" }, "4471")).toBeNull();
    expect(poInvoiceLine({ poNumberOn: true, invoicePoLabel: "PO number: {po}" }, "")).toBeNull();
    expect(poInvoiceLine({ poNumberOn: true, invoicePoLabel: "PO number: {po}" }, "4471")).toBe("PO number: 4471");
  });
});

describe("audit: the statement CSV", () => {
  it("a value a spreadsheet would run as a formula is made plain text", () => {
    const csv = statementCsv({ customerId: 1, customerName: "X", month: null, totalCents: 100, paidCents: 0, dueCents: 100, lines: [{ orderId: 5, eventDate: "2026-12-16", status: "CONFIRMED", totalCents: 100, paidCents: 0, dueCents: 100, invoiceNumber: "=HYPERLINK(\"x\")" }] });
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(`"1.00"`);
  });
});
