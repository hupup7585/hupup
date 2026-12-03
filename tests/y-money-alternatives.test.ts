import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Payments decisions Y42-Y50, section D (Admin money actions): the alternatives Abraham listed, each an Admin option that
 * starts Off (or at today's choice). Defaults are today's behavior; each alternative works; money is Owner only and logged.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

const { db, schema } = await import("@/lib/db");
const { eq } = await import("drizzle-orm");
const { SETTING_DEFAULTS } = await import("@/lib/settings");
const alt = await import("@/lib/money-alternatives");
const { parseMoneyToCents } = await import("@/lib/money");
const D = SETTING_DEFAULTS as Record<string, unknown>;
const src = (p: string) => readFileSync(p, "utf8");

async function setSetting(key: string, value: unknown) {
  await db.delete(schema.appSettings).where(eq(schema.appSettings.key, key));
  await db.insert(schema.appSettings).values({ key, value } as never);
}
let n = 0;
async function paidOrder(paidCents: number, method: string | null = "cash") {
  const [c] = await db.insert(schema.customers).values({ phone: `+18455550${String(++n).padStart(3, "0")}`, name: "Test Customer" }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "ADMIN", customerId: c.id, eventDate: "2027-03-10", pickupDate: "2027-03-11", subtotalCents: 20000, totalCents: 20000, paidCents, paymentMethod: method } as never).returning();
  return { orderId: o.id as number, customerId: c.id as number };
}
const orderRow = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const logs = async (action: string) => db.select().from(schema.auditLog).where(eq(schema.auditLog.action, action));

describe("defaults are today's behavior", () => {
  it("every new option starts Off or at today's choice", () => {
    expect(D.chargeCardAnyAmountOn).toBe(false);
    expect(D.chargeCardOwnerOnly).toBe(false);
    expect(D.payMethodChangeOwnerOnly).toBe(false);
    expect(D.correctPaymentAskOwner).toBe(false);
    expect(D.setupAdminOn).toBe(true);
    expect(D.setupWebsiteOn).toBe(true);
    expect(D.setupPhoneOn).toBe(true);
    expect(D.officeSendsInvoices).toBe(false);
    expect(D.invoiceAfterChangeStyle).toBe("today");
    expect(D.invoiceCreditNoteWords).toBe("");
    expect(D.invoiceBadgeOn).toBe(true);
  });
});

describe("Y42 Charge card now: Owner only, and any amount", () => {
  it("default: whoever has Money and charges may charge, never over the balance due, with today's message", () => {
    expect(alt.chargeCardNowRoleOk(D, "secretary")).toBe(true);
    expect(alt.chargeCardNowRoleOk(D, "owner")).toBe(true);
    expect(alt.chargeAnyAmountAllowed(D, "owner")).toBe(false);
    expect(alt.chargeAmountCheck({ cents: 10001, due: 10000, anyAmount: false, parse: parseMoneyToCents })).toEqual({ ok: false, message: "The amount can't be more than the balance due ($100.00)." });
    expect(alt.chargeAmountCheck({ cents: 10000, due: 10000, anyAmount: false, parse: parseMoneyToCents })).toEqual({ ok: true, over: false });
  });
  it("Owner only: the Secretary is refused, the Owner is not", () => {
    const s = { ...D, chargeCardOwnerOnly: true };
    expect(alt.chargeCardNowRoleOk(s, "secretary")).toBe(false);
    expect(alt.chargeCardNowRoleOk(s, "owner")).toBe(true);
  });
  it("any amount: Owner only, and only after typing the same amount again", () => {
    const s = { ...D, chargeCardAnyAmountOn: true };
    expect(alt.chargeAnyAmountAllowed(s, "secretary")).toBe(false);
    expect(alt.chargeAnyAmountAllowed(s, "owner")).toBe(true);
    const base = { cents: 25000, due: 10000, anyAmount: true, parse: parseMoneyToCents };
    expect(alt.chargeAmountCheck(base).ok).toBe(false);
    expect(alt.chargeAmountCheck({ ...base, confirm: "240.00" }).ok).toBe(false);
    expect(alt.chargeAmountCheck({ ...base, confirm: "$250" })).toEqual({ ok: true, over: true });
  });
  it("wired in chargeCardNowAction (logged) and on the order page", () => {
    const a = src("src/app/admin/(app)/orders/actions.ts");
    expect(a).toContain("alt.chargeCardNowRoleOk(altSettings, session.role)");
    expect(a).toContain("if (due <= 0 && !anyAmount) return { ok: false, message: \"Nothing left to pay\" };");
    expect(a).toContain('action: "order.staff_card_any_amount"');
    expect(src("src/app/admin/(app)/orders/[id]/page.tsx")).toContain("canChargeCardNow=");
  });
});

describe("Y45 change of payment method (no money moves)", () => {
  it("new, so Off by default (nobody sees the panel); On: Owner and Secretary; Owner only with the second switch; Delivery never", () => {
    expect((D as Record<string, unknown>).payMethodChangeOn).toBe(false);
    expect(alt.payMethodChangeAllowed(D, "owner")).toBe(false);
    expect(alt.payMethodChangeAllowed(D, "secretary")).toBe(false);
    const on = { ...D, payMethodChangeOn: true };
    expect(alt.payMethodChangeAllowed(on, "owner")).toBe(true);
    expect(alt.payMethodChangeAllowed(on, "secretary")).toBe(true);
    expect(alt.payMethodChangeAllowed(on, "delivery")).toBe(false);
    expect(alt.payMethodChangeAllowed({ ...on, payMethodChangeOwnerOnly: true }, "secretary")).toBe(false);
    expect(alt.payMethodChangeAllowed({ ...on, payMethodChangeOwnerOnly: true }, "owner")).toBe(true);
  });
  it("changes only the recorded way, logged with old and new; paid amount unchanged", async () => {
    const { orderId } = await paidOrder(5000, "cash");
    const by = { userId: null, name: "Leah", role: "secretary" };
    expect((await alt.changePaymentMethod(orderId, "bitcoin", "x", by)).ok).toBe(false);
    expect((await alt.changePaymentMethod(orderId, "check", "", by)).ok).toBe(false);
    expect((await alt.changePaymentMethod(orderId, "check", "Was a check", by)).ok).toBe(true);
    const o = await orderRow(orderId);
    expect(o.paymentMethod).toBe("check");
    expect(o.paidCents).toBe(5000);
    const l = (await logs("order.payment_method_changed")).find((r) => r.entityId === String(orderId))!;
    expect(l.before).toEqual({ paymentMethod: "cash" });
    const unpaid = await paidOrder(0, null);
    expect((await alt.changePaymentMethod(unpaid.orderId, "check", "x", by)).ok).toBe(false);
  });
});

describe("Y46 Secretary correction with the Owner's approval", () => {
  it("default Off: the Secretary may not ask", () => {
    expect(alt.secretaryMayAskCorrection(D, "secretary")).toBe(false);
    expect(alt.secretaryMayAskCorrection({ ...D, correctPaymentAskOwner: true }, "secretary")).toBe(true);
    expect(alt.secretaryMayAskCorrection({ ...D, correctPaymentAskOwner: true }, "delivery")).toBe(false);
  });
  it("a request changes nothing; decline changes nothing; approve corrects it", async () => {
    const { orderId } = await paidOrder(10000);
    const sec = { userId: null, name: "Leah" };
    const owner = { userId: null, name: "Owner" };
    expect((await alt.requestCorrection(orderId, 9000, "Typed wrong", sec)).ok).toBe(true);
    expect((await orderRow(orderId)).paidCents).toBe(10000);
    let pend = await alt.pendingCorrections(orderId);
    expect(pend.map((p) => p.cents)).toEqual([9000]);
    expect((await alt.decideCorrection(orderId, pend[0].id, false, owner)).ok).toBe(true);
    expect((await orderRow(orderId)).paidCents).toBe(10000);
    expect(await alt.pendingCorrections(orderId)).toEqual([]);
    await alt.requestCorrection(orderId, 9500, "Typed wrong again", sec);
    pend = await alt.pendingCorrections(orderId);
    expect((await alt.decideCorrection(orderId, pend[0].id, true, owner)).ok).toBe(true);
    expect((await orderRow(orderId)).paidCents).toBe(9500);
    expect((await alt.decideCorrection(orderId, pend[0].id, true, owner)).ok).toBe(false); // answered already
  });
  it("an Approve and a Decline at the same moment: exactly one decision is made (Payments audit, Dec 3, 2026)", async () => {
    const { orderId } = await paidOrder(12000);
    const sec = { userId: null, name: "Leah" };
    const owner = { userId: null, name: "Owner" };
    await alt.requestCorrection(orderId, 11000, "Typed wrong", sec);
    const [p] = await alt.pendingCorrections(orderId);
    const [a, d] = await Promise.all([alt.decideCorrection(orderId, p.id, true, owner), alt.decideCorrection(orderId, p.id, false, owner)]);
    expect([a.ok, d.ok].filter(Boolean)).toHaveLength(1);
    const decided = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.payment_correct_decided"));
    expect(decided.filter((r) => Number((r.after as { requestId?: number }).requestId) === p.id)).toHaveLength(1);
    expect((await orderRow(orderId)).paidCents).toBe(a.ok ? 11000 : 12000);
  });
  it("approve is refused, nothing changed, when the amount paid moved since the request (Admin audit, Dec 3, 2026)", async () => {
    const { orderId } = await paidOrder(15000);
    const sec = { userId: null, name: "Leah" };
    const owner = { userId: null, name: "Owner" };
    await alt.requestCorrection(orderId, 10000, "Typed wrong", sec);
    let pend = await alt.pendingCorrections(orderId);
    expect(pend[0].paidWhenAsked).toBe(15000);
    await db.update(schema.orders).set({ paidCents: 20000 }).where(eq(schema.orders.id, orderId)); // a payment came in
    const r = await alt.decideCorrection(orderId, pend[0].id, true, owner);
    expect(r.ok).toBe(false);
    expect(r.message).toContain("Not changed");
    expect(r.message).toContain("Decline this request");
    expect((await orderRow(orderId)).paidCents).toBe(20000);
    // the Secretary's own request is not sent when the page showed an older amount
    expect((await alt.requestCorrection(orderId, 9000, "Typed wrong", sec, 15000)).message).toMatch(/^Not sent: .*Reload the page/);
    expect((await alt.requestCorrection(orderId, 9000, "Typed wrong", sec, 20000)).ok).toBe(true);
    const extra = (await alt.pendingCorrections(orderId)).find((p) => p.cents === 9000)!;
    expect((await alt.decideCorrection(orderId, extra.id, false, owner)).ok).toBe(true);
    // declined, then asked again with the right amount: applies
    expect((await alt.decideCorrection(orderId, pend[0].id, false, owner)).ok).toBe(true);
    await alt.requestCorrection(orderId, 18000, "Typed wrong", sec);
    pend = await alt.pendingCorrections(orderId);
    expect((await alt.decideCorrection(orderId, pend[0].id, true, owner)).ok).toBe(true);
    expect((await orderRow(orderId)).paidCents).toBe(18000);
  });
});

describe("Y47 Setup per path", () => {
  it("default: offered on all three paths; each can be turned off alone", async () => {
    for (const p of ["admin", "website", "phone"] as const) expect(alt.setupPathOn(D, p)).toBe(true);
    expect(await alt.setupOfferedOn("phone")).toBe(true);
    await setSetting("setupPhoneOn", false);
    expect(await alt.setupOfferedOn("phone")).toBe(false);
    expect(await alt.setupOfferedOn("website")).toBe(true);
    await setSetting("setupPhoneOn", true);
  });
  it("wired on each path", () => {
    expect(src("src/lib/ivr/flow.ts")).toContain('setupOfferedOn("phone"))) return null;');
    expect(src("src/app/pay/[orderId]/page.tsx")).toContain('setupOfferedOn("website")');
    expect(src("src/app/pay/[orderId]/actions.ts")).toContain('setupOfferedOn("website")');
    expect(src("src/app/admin/(app)/pos/actions.ts")).toContain('setupOfferedOn("admin")');
    expect(src("src/app/admin/(app)/pos/page.tsx")).toContain('setupOfferedOn("admin")');
  });
});

describe("Y48 Secretary may send Books invoices", () => {
  it("default Off: Books only; On: the Secretary (never Delivery)", () => {
    expect(alt.secretaryMaySendInvoices(D, "secretary")).toBe(false);
    expect(alt.secretaryMaySendInvoices({ ...D, officeSendsInvoices: true }, "secretary")).toBe(true);
    expect(alt.secretaryMaySendInvoices({ ...D, officeSendsInvoices: true }, "delivery")).toBe(false);
  });
  it("canSendBooksInvoices follows the switch for a Secretary without Books access", async () => {
    const { canSendBooksInvoices } = await import("@/lib/books");
    expect(await canSendBooksInvoices({ role: "secretary", userId: null })).toBe(false);
    await setSetting("officeSendsInvoices", true);
    expect(await canSendBooksInvoices({ role: "secretary", userId: null })).toBe(true);
    expect(await canSendBooksInvoices({ role: "delivery", userId: null })).toBe(false);
    await setSetting("officeSendsInvoices", false);
  });
  it("only the invoice actions open to her; a credit note, Set Status and Void stay Books only", () => {
    const a = src("src/app/admin/(app)/bookkeeping/invoice-actions.ts");
    expect(a).toContain('}, s(f, "kind") !== "credit_note");');
    expect(a.slice(a.indexOf("export async function manualStatusAction"), a.indexOf("export async function quoteToInvoiceAction"))).not.toContain("true);");
    const p = src("src/app/admin/(app)/bookkeeping/invoice/[id]/page.tsx");
    expect(p).toContain("{books && doc.status !== \"void\" && (");
  });
});

describe("Y49 credit note style and Y50 badge", () => {
  const fake = (balanceCents: number) =>
    ({ doc: { id: 1, kind: "invoice", number: "INV-1", customerName: "A", customerEmail: null, customerPhone: null, billingAddress: null, issueDate: "2027-01-01", dueDate: "2027-01-01", orderId: null, notes: null, amountCents: 10000, subtotalCents: null, discountCents: 0, taxCents: 0, depositRequiredCents: 0, taxExempt: false, exemptCertNo: null }, lines: [], payments: [{ id: 1, kind: "payment", amountCents: 10000 - balanceCents }], credits: [], paidCents: 10000 - balanceCents, creditCents: 0, balanceCents, cancelled: false, status: "Paid" }) as never;
  it("defaults: badge shown, no credit note line", async () => {
    expect(alt.invoiceBadgeShown(D)).toBe(true);
    expect(alt.creditNoteWords(D)).toBe("");
    expect(alt.creditNoteWords({ ...D, invoiceAfterChangeStyle: "creditNote" })).toBe(""); // empty draft words = today
    expect(alt.creditNoteWords({ ...D, invoiceCreditNoteWords: "Credit" })).toBe(""); // style today
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const Inv = (await import("@/components/InvoiceDocument")).default;
    const html = renderToStaticMarkup(createElement(Inv, { d: fake(-2000) }));
    expect(html).toContain("data-invoice-badge");
    expect(html).not.toContain("data-invoice-credit-note-line");
    const off = renderToStaticMarkup(createElement(Inv, { d: fake(-2000), badge: false, creditNoteWords: "Credit" }));
    expect(off).not.toContain("data-invoice-badge");
    expect(off).toContain("data-invoice-credit-note-line");
    expect(off).toContain("-$20.00");
    // the pages pass the Admin options on d.view
    const viaView = renderToStaticMarkup(createElement(Inv, { d: Object.assign(fake(-2000) as object, { view: { badge: false, creditNoteWords: "" } }) as never }));
    expect(viaView).not.toContain("data-invoice-badge");
    expect(src("src/app/invoice/[id]/page.tsx")).toContain("invoiceViewOptions()");
    expect(src("src/app/admin/(app)/bookkeeping/invoice/[id]/page.tsx")).toContain("invoiceViewOptions()");
  });
  it("Y50 Off hides the badge; Y49 creditNote with words shows the line", () => {
    expect(alt.invoiceBadgeShown({ ...D, invoiceBadgeOn: false })).toBe(false);
    expect(alt.creditNoteWords({ ...D, invoiceAfterChangeStyle: "creditNote", invoiceCreditNoteWords: " Credit " })).toBe("Credit");
  });
});
