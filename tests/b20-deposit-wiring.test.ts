import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

/* Books request B-20 (Dec 3, 2026, approved): the deposit rules (item 46) connected to the payment path. depositOn "no"
   (the default) = exactly today on every path. "yes" with Abraham's approved deposit words: the pay link and New Booking's
   card page ask the deposit, Charge Card Now offers it, a payment that reaches it confirms the order (Status History:
   "Deposit $X paid; $Y due by ..."), later payments keep it confirmed, and the balance reminder goes to the Owner only.
   No approved words: the deposit cannot be turned on. The phone charges the full amount (no new spoken words). Memory DB,
   no real charge: the card page is only a link built here; nothing calls Sola. */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string }[], texts: [] as string[], redirected: "" }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }),
  sendSms: async (_to: string, body: string) => (h.texts.push(body), { sent: true }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "1.2.3.4", "user-agent": "UA" }) }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => ((h.redirected = u), undefined), notFound: () => undefined }));
vi.mock("@/lib/order-pricing", async (orig) => ({ ...(await orig<typeof import("@/lib/order-pricing")>()), ensurePriced: async () => true, ensureGroupPriced: async () => true }));
vi.mock("@/lib/rental-terms", async (orig) => ({ ...(await orig<typeof import("@/lib/rental-terms")>()), recordTermsAcceptance: async () => 1 }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

process.env.AUTH_SECRET = "test-secret-at-least-24-characters-long";
process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
process.env.ADMIN_EMAIL = "owner@example.com";

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, getSettings } from "@/lib/settings";
import { getPaymentGroup, markGroupPaid, markPaid } from "@/lib/orders";
import { cardOfferCents, depositActive, depositOnRefusal, depositPlan, linkChargeCents, planDay } from "@/lib/deposit-rules";
import { depositBalanceReminders } from "@/lib/deposit-balance";
import { featureSwitches } from "@/lib/feature-switches";
import { saveDepositAction } from "@/app/admin/(app)/owner-settings/deposit/actions";
import { saveDraft, publishDraft } from "@/lib/config-versions";

const { agreeAndPayAction } = await import("@/app/pay/[orderId]/actions");
const { payToken } = await import("@/lib/rental-terms");

const st = async () => (await getSettings()) as unknown as Record<string, unknown>;
const set = async (k: string, v: string) => saveSetting(k as never, v as never, null, "test");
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
const history = async (id: number) => (await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, String(id)))).map((a) => `${a.action} ${JSON.stringify(a.after)}`).join("\n");
const underpaid = () => h.emails.filter((e) => /paid less than the total/.test(e.subject));
const amountOf = () => new URL(h.redirected).searchParams.get("xAmount");

async function depositsOff() {
  await set("depositOn", "no");
  await set("depositWords", "");
}
async function depositsOn(kind = "percent", value = "50", words = WORDS) {
  await set("depositWords", words);
  await set("depositKind", kind);
  await set("depositValue", value);
  await set("depositBalanceDaysBefore", "3");
  await set("depositOn", "yes");
}

beforeEach(() => {
  h.emails.length = 0;
  h.texts.length = 0;
  h.redirected = "";
});

describe("B-20: depositOn \"no\" (the default) is today on every path", () => {
  it("starts off: no deposit, the switch list shows Off", async () => {
    expect((await st()).depositOn).toBe("no");
    expect(depositActive(await st())).toBe(false);
    expect(featureSwitches(await st()).find((x) => x.id === "deposit")!.state).toBe("Off");
  });

  it("the pay link, New Booking and Charge Card Now ask the full amount", async () => {
    const id = await mkOrder(30000, "2027-05-10");
    const g = (await getPaymentGroup(id))!;
    expect(linkChargeCents(g.orders, g.due, await st())).toBe(30000);
    expect(cardOfferCents(g.primary.order, 30000, await st())).toBe(30000);
    await agreeAndPayAction(id, payToken(id), true);
    expect(amountOf()).toBe("300.00");
  });

  it("a short payment still needs attention with the underpaid email, as today", async () => {
    const id = await mkOrder(30000, "2027-05-11");
    await markPaid(id, 15000, "sola", "OFF-1");
    const o = await row(id);
    expect([o.status, o.paidCents]).toEqual(["NEEDS_ATTENTION", 15000]);
    expect(o.notes).toContain("Paid $150.00 of $300.00");
    expect(o.notes).not.toMatch(/Deposit/);
    expect(underpaid()).toHaveLength(1);
  });

  it("a group paid half the way still leaves day 2 needing attention, as today", async () => {
    const a = await mkOrder(20000, "2027-05-12");
    const b = await mkOrder(10000, "2027-05-13", a);
    await markGroupPaid(a, 15000, "sola", "OFF-G");
    expect([(await row(a)).status, (await row(b)).status]).toEqual(["NEEDS_ATTENTION", "NEEDS_ATTENTION"]);
    expect([(await row(a)).paidCents, (await row(b)).paidCents]).toEqual([15000, 0]);
  });
});

describe("B-20: no approved deposit words = no deposit", () => {
  it("Settings > Deposit refuses turning it on and says why; nothing changes", async () => {
    await depositsOff();
    await set("depositWordsDraft", WORDS); // a draft never counts
    const r = await saveDepositAction({ on: true, kind: "percent", value: "50", days: "0" });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/deposit words for customers are not approved/);
    expect((await st()).depositOn).toBe("no");
    expect(depositOnRefusal("yes", "")).toBeTruthy();
    expect(depositOnRefusal("no", "")).toBeNull();
    expect(depositOnRefusal("yes", WORDS)).toBeNull();
  });

  it("All Settings cannot publish it either (edited on its own page; the publish step refuses it too)", async () => {
    await expect(saveDraft("depositOn", "yes", null, "test the guard")).rejects.toThrow(/its own page/);
    expect(readFileSync("src/lib/config-versions.ts", "utf8")).toContain('key === "depositOn" && waiting.status === "draft"');
    expect(typeof publishDraft).toBe("function");
    expect((await st()).depositOn).toBe("no");
  });

  it("switched on some other way (an undo) without approved words: still paid as today", async () => {
    await set("depositOn", "yes");
    expect(depositActive(await st())).toBe(false);
    const id = await mkOrder(30000, "2027-05-14");
    const g = (await getPaymentGroup(id))!;
    expect(linkChargeCents(g.orders, g.due, await st())).toBe(30000);
    await markPaid(id, 15000, "sola", "NOWORDS-1");
    expect((await row(id)).status).toBe("NEEDS_ATTENTION");
    expect(underpaid()).toHaveLength(1);
    await depositsOff();
  });
});

describe("B-20: depositOn \"yes\" with approved words", () => {
  it("the pay link asks the deposit and shows only the approved words", async () => {
    await depositsOn();
    expect((await saveDepositAction({ on: true, kind: "percent", value: "50", days: "3" })).ok).toBe(true); // allowed now
    const id = await mkOrder(30000, "2027-06-10");
    const g = (await getPaymentGroup(id))!;
    expect(linkChargeCents(g.orders, g.due, await st())).toBe(15000);
    await agreeAndPayAction(id, payToken(id), true);
    expect(amountOf()).toBe("150.00"); // the server's amount
    const page = readFileSync("src/app/pay/[orderId]/page.tsx", "utf8");
    expect(page).toContain("DR.depositWordsText(depositSt"); // the approved words only
    expect(page).toContain("amountCents: charge");
  });

  it("paying the deposit confirms the order with the balance line; no underpaid email; a second payment completes it", async () => {
    const id = await mkOrder(30000, "2027-06-20");
    await markPaid(id, 15000, "sola", "DEP-1");
    let o = await row(id);
    expect([o.status, o.paidCents]).toEqual(["CONFIRMED", 15000]);
    expect(o.notes).toContain("Deposit $150.00 paid; $150.00 due by Thursday, June 17, 2027.");
    expect(underpaid()).toHaveLength(0);
    const hist = await history(id);
    expect(hist).toContain("order.deposit_confirmed");
    const sh = (await (await import("@/lib/status-history")).statusHistory(id)).map((x) => `${x.h.toStatus}: ${x.h.reason ?? ""}`).join("\n");
    expect(sh).toMatch(/CONFIRMED: Paid \$150\.00 by sola: Deposit \$150\.00 paid; \$150\.00 due by Thursday, June 17, 2027\./); // Status History
    await markPaid(id, 5000, "cash", null);
    o = await row(id);
    expect([o.status, o.paidCents]).toEqual(["CONFIRMED", 20000]);
    await markPaid(id, 10000, "sola", "DEP-2");
    o = await row(id);
    expect([o.status, o.paidCents]).toEqual(["CONFIRMED", 30000]);
    expect(underpaid()).toHaveLength(0);
  });

  it("less than the deposit still needs attention", async () => {
    const id = await mkOrder(30000, "2027-06-21");
    await markPaid(id, 10000, "sola", "DEP-LOW");
    expect((await row(id)).status).toBe("NEEDS_ATTENTION");
    expect(underpaid()).toHaveLength(1);
  });

  it("New Booking and Charge Card Now offer the deposit", async () => {
    const id = await mkOrder(30000, "2027-06-22");
    const o = await row(id);
    expect(cardOfferCents(o, 30000, await st())).toBe(15000);
    expect(cardOfferCents({ ...o, status: "CONFIRMED" }, 30000, await st())).toBe(30000); // pay on delivery: the balance
    expect(cardOfferCents({ ...o, paidCents: 15000 }, 15000, await st())).toBe(15000); // deposit reached: the balance
    const pos = readFileSync("src/app/admin/(app)/pos/actions.ts", "utf8");
    expect(pos).toContain("DR.cardOfferCents(full!.order, total, depSt)");
    expect(pos).toContain("amountCents: charge");
    expect(readFileSync("src/app/admin/(app)/orders/[id]/OrderActions.tsx", "utf8")).toContain("props.cardOffer ? (props.cardOffer.cents / 100).toFixed(2)");
  });

  it("multi-day group (percent): the link asks the group's deposit and each day is confirmed at its own deposit", async () => {
    const a = await mkOrder(20000, "2027-07-04");
    const b = await mkOrder(10000, "2027-07-05", a);
    const g = (await getPaymentGroup(a))!;
    expect(g.due).toBe(30000);
    expect(linkChargeCents(g.orders, g.due, await st())).toBe(15000);
    await agreeAndPayAction(a, payToken(a), true);
    expect(amountOf()).toBe("150.00");
    await markGroupPaid(a, 15000, "sola", "GRP-1");
    const [A, B] = [await row(a), await row(b)];
    expect([A.status, A.paidCents, B.status, B.paidCents]).toEqual(["CONFIRMED", 10000, "CONFIRMED", 5000]);
    expect(underpaid()).toHaveLength(0);
    expect(B.notes).toContain("Deposit $50.00 paid; $50.00 due by");
  });

  it("multi-day group (a set amount): the amount once for the booking, split by the days' totals", async () => {
    await set("depositKind", "amount");
    await set("depositValue", "6000");
    const a = await mkOrder(20000, "2027-07-11");
    const b = await mkOrder(10000, "2027-07-12", a);
    const g = (await getPaymentGroup(a))!;
    expect(linkChargeCents(g.orders, g.due, await st())).toBe(6000);
    expect(depositPlan(g.orders.map((d) => planDay(d.order)), await st())!.needs).toEqual([4000, 2000]);
    await markGroupPaid(a, 7000, "sola", "GRP-2"); // a little more than the deposit: the extra goes on day by day
    const [A, B] = [await row(a), await row(b)];
    expect([A.status, A.paidCents, B.status, B.paidCents]).toEqual(["CONFIRMED", 5000, "CONFIRMED", 2000]);
    expect(underpaid()).toHaveLength(0);
    await set("depositKind", "percent");
    await set("depositValue", "50");
  });

  it("the phone charges the full amount (no new spoken words) and that confirms as today", async () => {
    // B-20 phone (Dec 3, 2026): the phone takes the deposit only behind its own Admin switch (phoneDepositOn, Off) and
    // only once its spoken line is approved; otherwise the whole amount due, as before (tests/b20-phone-deposit.test.ts)
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(flow).toContain("const charge = await phoneCharge(ctx, group);\n    const attempt = await startAttempt(o, ctx.callSid, charge);");
    expect(flow).toContain("amountCents: charge, orderNumber: orderNumber(o)");
    const pd = readFileSync("src/lib/phone-deposit.ts", "utf8");
    expect(pd).toContain("if (group.due <= 0 || !phoneDepositLive(st, prompts)) return group.due;");
    expect(pd).toContain("return switchOn(st) && depositActive(st) && !promptWaiting(prompts, PHONE_DEPOSIT_PROMPT);");
    expect((await import("@/lib/settings")).SETTING_DEFAULTS).toMatchObject({ phoneDepositOn: false });
    const id = await mkOrder(30000, "2027-07-20");
    await markGroupPaid(id, 30000, "sola_phonepay", "PHONE-1");
    const o = await row(id);
    expect([o.status, o.paidCents]).toEqual(["CONFIRMED", 30000]);
    expect(o.notes ?? "").not.toMatch(/Deposit/);
  });

  it("the balance reminder goes to the Owner only, once, and never to the customer", async () => {
    const id = await mkOrder(40000, "2027-08-10");
    await markPaid(id, 20000, "sola", "REM-1");
    h.emails.length = 0;
    h.texts.length = 0;
    expect((await depositBalanceReminders(new Date("2027-06-01T15:00:00Z"))).orders).toBe(0); // nothing due yet
    const r = await depositBalanceReminders(new Date("2027-08-08T15:00:00Z")); // due Aug 7 (3 days before)
    expect(r.orders).toBeGreaterThanOrEqual(1); // this order and the earlier test orders with a balance left
    expect(h.emails.every((e) => e.to === "owner@example.com")).toBe(true);
    expect(h.emails.map((e) => e.text).join("\n")).toMatch(/\$200\.00 still due, due by Saturday, August 7, 2027/);
    expect(h.texts).toHaveLength(0);
    h.emails.length = 0;
    expect((await depositBalanceReminders(new Date("2027-08-09T15:00:00Z"))).orders).toBe(0); // once per order
    expect(h.emails).toHaveLength(0);
  });

  it("deposits off: the reminder does nothing", async () => {
    await depositsOff();
    expect(await depositBalanceReminders(new Date("2027-12-01T15:00:00Z"))).toEqual({ skipped: "deposits are off", orders: 0 });
    expect(h.emails).toHaveLength(0);
  });
});

describe("B-20 audit: a set-amount deposit split over several days adds up to exactly the deposit", () => {
  it("largest remainder, never more than a day's total, at least 1 cent per day with a total", async () => {
    const { splitSetDeposit } = await import("@/lib/deposit-rules");
    expect(splitSetDeposit(10000, [10000, 10000, 10000])).toEqual([3334, 3333, 3333]); // the leftover cent on the first day
    expect(splitSetDeposit(10000, [10000, 20000, 20000])).toEqual([2000, 4000, 4000]);
    expect(splitSetDeposit(100, [3001, 2000, 1000])).toEqual([51, 33, 16]); // first day (Books' default)
    expect(splitSetDeposit(100, [3001, 2000, 1000], "largestRemainder")).toEqual([50, 33, 17]);
    expect(splitSetDeposit(9000, [1000, 20000])).toEqual([429, 8571]);
    expect(splitSetDeposit(100, [1, 99999])).toEqual([1, 99]);
    expect(splitSetDeposit(5000, [0, 3000, 3000])).toEqual([0, 2500, 2500]);
    expect(splitSetDeposit(9000, [2000, 3000])).toEqual([2000, 3000]); // more than the total: the whole total
    let seed = 7;
    const rnd = (n: number) => ((seed = (seed * 48271) % 2147483647), seed % n);
    for (let k = 0; k < 500; k++) {
      const totals = Array.from({ length: 1 + rnd(5) }, () => 1 + rnd(60000));
      const D = 1 + rnd(totals.reduce((n, t) => n + t, 0));
      const s = splitSetDeposit(D, totals, k % 2 ? "largestRemainder" : "firstDay");
      expect(s.reduce((n, x) => n + x, 0)).toBe(D);
      s.forEach((x, i) => expect(x).toBeLessThanOrEqual(totals[i]));
      if (D >= totals.length) s.forEach((x) => expect(x).toBeGreaterThanOrEqual(1));
    }
  });
});
