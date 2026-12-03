import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Tax exempt orders (Abraham, Nov 26, 2026, 9:56 / 9:57 PM; Hark for Abraham, Nov 29, 2026, 5:32 and 5:37 PM):
 *  - the box: sales tax $0 in the live total, the saved order, the payment link, the invoice, the books and the Sales
 *    tax report (listed as a tax-exempt sale for its county); unticked, the tax comes back
 *  - no delivery (out for delivery, delivered) until the certificate FILE is attached; a number alone is not enough
 *  - Send certificate form: the ST-119.1 PDF by email (attached) and a link by text, in Abraham's approved words;
 *    sent by itself once when a tax exempt booking is saved without its file; the button resends; every send logged
 */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string; files: { filename: string; content: string }[] }[], texts: [] as { to: string; body: string }[], links: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (to: string, subject: string, text: string, files: { filename: string; content: string }[] = []) => (h.emails.push({ to, subject, text, files }), { sent: true }),
  sendSms: async (to: string, body: string) => (h.texts.push({ to, body }), { sent: true }),
  sendOrderText: async (x: { body: string }) => (h.links.push(x.body), { texted: true, emailed: false, message: "ok" }),
}));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }), requireStaff: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/clock", async (orig) => ({ ...(await orig<typeof import("@/lib/clock")>()), calendarNow: () => new Date("2026-12-01T17:00:00Z") }));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), bookingLock: () => ({ locked: false }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async (address: string | null) => (!address ? { ok: false, reason: "no_address" } : { ok: true, zone: "Monroe", feeCents: 1500, kind: "outside" }),
}));
vi.mock("@/lib/delivery-flat", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-flat")>()), bookingFlatDelivery: async () => ({ cents: 1500 }) }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { ensurePriced } from "@/lib/order-pricing";
import { taxOn } from "@/lib/pricing";
import { getSettings } from "@/lib/settings";
import { attachExemptFile, formDate, normalizeExemptNumber, sendCertificateForm, setTaxExempt } from "@/lib/tax-exempt";
import { sendPayLinkAction, updateStatusAction } from "@/app/admin/(app)/orders/actions";
import { markDoneAction, stageAction } from "@/app/admin/deliveries/actions";

const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
let rate = "8.125";
let n = 0;
async function order(opts: { taxExempt?: boolean; status?: string; eventDate?: string } = {}) {
  n++;
  const [cu] = await db.insert(schema.customers).values({ name: "Yeshiva Office", phone: `+1845555${String(6100 + n)}`, email: `office${n}@example.org` }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status: opts.status ?? "PENDING_PAYMENT", channel: "POS", customerId: cu.id, eventDate: opts.eventDate ?? "2026-12-06", pickupDate: "2026-12-07", deliveryAddress: "12 Forest Road, Monroe, NY 10950", subtotalCents: 20000, taxExempt: opts.taxExempt ?? false, holdExpiresAt: new Date(Date.now() + 25 * 60_000) } as never)
    .returning();
  return o.id;
}
const audit = async (id: number, action: string) => db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, action), eq(schema.auditLog.entityId, String(id))));

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupupattractions.com";
  process.env.PUBLIC_SITE_URL = "https://hupupattractions.com";
  process.env.AUTH_SECRET = "test-secret";
  rate = String((await getSettings()).salesTaxPercent);
});
beforeEach(() => {
  h.emails.length = 0;
  h.texts.length = 0;
  h.links.length = 0;
});

describe("tax exempt: no sales tax anywhere", () => {
  it("priced as tax exempt: tax $0 on the saved order, the payment link amount and the invoice", async () => {
    const id = await order({ taxExempt: true });
    expect(await ensurePriced(id)).toBe(true);
    const o = await get(id);
    expect([o.taxCents, o.taxPercent, o.totalCents]).toEqual([0, "0", 21500]);
    expect((await sendPayLinkAction(id)).ok).toBe(true);
    expect(h.links.at(-1)).toContain("$215.00 due");
    const { docFromBooking } = await import("@/lib/invoices");
    const doc = await docFromBooking(id, "invoice", null);
    expect([doc.taxCents, doc.taxExempt, doc.amountCents]).toEqual([0, true, 21500]);
  });

  it("the live total on New booking has no tax when the box is ticked", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", sortOrder: 1, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle TX", priceCents: 20000, quantity: 3, active: true }).returning();
    const { quoteBooking } = await import("@/lib/order-pricing");
    const base = { items: [{ productId: p.id, qty: 1 }], eventDate: "2026-12-08", thuSun: false, phone: null, address: "12 Forest Road, Monroe, NY 10950" };
    const taxed = await quoteBooking(base);
    const free = await quoteBooking({ ...base, taxExempt: true });
    expect(taxed.taxCents).toBe(taxOn(20000 + 1500, rate));
    expect([free.taxCents, free.totalCents]).toEqual([0, 21500]);
  });

  it("books and the Sales tax report: the payment is a tax-exempt sale for its county", async () => {
    const id = await order({ taxExempt: true });
    await ensurePriced(id);
    const { markPaid } = await import("@/lib/orders");
    await markPaid(id, 21500, "check", null, { bookDate: "2026-12-01" });
    const [e] = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id));
    expect([e.taxCents, e.taxExempt]).toEqual([0, true]);
    const { salesTaxSummary } = await import("@/lib/books-reports");
    const s = await salesTaxSummary("2026-12-01", "2026-12-01");
    expect(s.exemptCents).toBeGreaterThanOrEqual(21500);
  });

  it("ticked on a saved order: tax goes to $0 and the total drops; unticked: the tax comes back (logged)", async () => {
    const id = await order();
    await ensurePriced(id);
    const tax = taxOn(21500, rate);
    expect([(await get(id)).taxCents, (await get(id)).totalCents]).toEqual([tax, 21500 + tax]);
    expect((await setTaxExempt(id, true, "123456", null)).ok).toBe(true);
    let o = await get(id);
    expect([o.taxExempt, o.exemptNumber, o.taxCents, o.totalCents]).toEqual([true, "EX-123456", 0, 21500]);
    expect((await setTaxExempt(id, false, "", null)).ok).toBe(true);
    o = await get(id);
    expect([o.taxExempt, o.taxCents, o.totalCents]).toEqual([false, tax, 21500 + tax]);
    expect((await audit(id, "order.tax_exempt")).length).toBe(2);
  });

  it("the exempt organization number: 6 digits (EX-######)", () => {
    expect(normalizeExemptNumber("123456")).toBe("EX-123456");
    expect(normalizeExemptNumber("ex-654321")).toBe("EX-654321");
    expect(normalizeExemptNumber("")).toBeNull();
    expect(normalizeExemptNumber("12345")).toBe(false);
    expect(normalizeExemptNumber("EX-1234567")).toBe(false);
  });
});

describe("tax exempt: no delivery until the certificate file is attached", () => {
  it("out for delivery and delivered are refused with only a number; allowed once the file is attached", async () => {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const id = await order({ taxExempt: true, status: "CONFIRMED", eventDate: today });
    await db.update(schema.orders).set({ exemptNumber: "EX-111111" }).where(eq(schema.orders.id, id));
    for (const r of [await stageAction(id, "delivery", "out_for_delivery"), await markDoneAction(id, "delivery"), await updateStatusAction(id, "DELIVERED")]) {
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/certificate file is not attached/);
    }
    expect((await get(id)).status).toBe("CONFIRMED");
    expect((await attachExemptFile(id, { name: "st-119.1.pdf", type: "application/pdf", bytes: Buffer.from("%PDF-1.4 signed") }, null)).ok).toBe(true);
    expect((await stageAction(id, "delivery", "out_for_delivery")).ok).toBe(true);
    expect((await markDoneAction(id, "delivery")).ok).toBe(true);
    expect((await get(id)).status).toBe("DELIVERED");
  });

  it("a government agency's purchase order can be attached instead (same spot); a wrong file type is refused", async () => {
    const id = await order({ taxExempt: true });
    expect((await attachExemptFile(id, { name: "purchase-order.docx", type: "application/msword", bytes: Buffer.from("x") }, null)).ok).toBe(false);
    expect((await attachExemptFile(id, { name: "school-district-PO.jpg", type: "image/jpeg", bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]) }, null)).ok).toBe(true);
    // new plan WF-3.3-6: the name and type say PDF but the bytes are not one
    expect((await attachExemptFile(id, { name: "fake.pdf", type: "application/pdf", bytes: Buffer.from("<html>not a pdf</html>") }, null)).message).toMatch(/not a real PDF or photo/);
    expect((await get(id)).exemptFileId).toBeTruthy();
  });
});

describe("tax exempt: Send certificate form", () => {
  it("the button: email with the ST-119.1 PDF attached and Abraham's words, text with the link; logged", async () => {
    const id = await order({ taxExempt: true, eventDate: "2026-12-06" });
    const r = await sendCertificateForm(id, null, "button");
    expect(r).toMatchObject({ ok: true, emailed: true, texted: true });
    const e = h.emails.at(-1)!;
    expect(e.subject).toBe(`Tax Exempt Form for Your Order #${1000 + id}`);
    expect(e.text).toContain(`Your order #${1000 + id} for Sunday, December 6, 2026 is marked tax exempt, so no sales tax was charged.`);
    expect(e.text).toContain("Dear Mosad/Organization,");
    expect(e.files).toHaveLength(1);
    expect(e.files[0].filename).toMatch(/ST-119\.1/);
    expect(Buffer.from(e.files[0].content, "base64").subarray(0, 5).toString()).toBe("%PDF-");
    expect(Buffer.from(e.files[0].content, "base64").length).toBe(86925);
    const t = h.texts.at(-1)!;
    expect(t.body).toBe(`Hup Up Attractions: Your order #${1000 + id} for Sunday, December 6, 2026 is tax exempt. Please fill out, sign and send back NYS Form ST-119.1 (also sent to your email): https://hupupattractions.com/forms/hup-up-st-119-1.pdf. We cannot deliver the rentals until we receive the completed form. Questions? Call (845) 777-7585.`);
    expect((await audit(id, "order.tax_form_sent"))[0].after).toMatchObject({ why: "button", emailed: true, texted: true });
    expect(formDate("2026-12-06")).toBe("Sunday, December 6, 2026");
  });

  it("sent by itself once when a booking is made tax exempt without its file; the button sends it again", async () => {
    const id = await order();
    await ensurePriced(id);
    await setTaxExempt(id, true, "", null);
    expect(h.emails).toHaveLength(1);
    await setTaxExempt(id, false, "", null);
    await setTaxExempt(id, true, "", null); // ticked again: not sent a second time by itself
    expect(h.emails).toHaveLength(1);
    await sendCertificateForm(id, null, "button");
    expect(h.emails).toHaveLength(2);
    expect((await audit(id, "order.tax_form_sent")).map((a) => (a.after as { why: string }).why).sort()).toEqual(["automatic", "button"]);
  });

  it("with the file already attached, nothing is sent by itself", async () => {
    const id = await order();
    await attachExemptFile(id, { name: "cert.pdf", type: "application/pdf", bytes: Buffer.from("%PDF-1.4") }, null);
    await setTaxExempt(id, true, "222222", null);
    expect(h.emails).toHaveLength(0);
  });

  it("the words are editable (Settings > Wording), with their blanks kept", async () => {
    const { WORD_DEFS, checkWords } = await import("@/lib/customer-words");
    const ids = WORD_DEFS.filter((d) => d.section === "taxexempt").map((d) => d.id);
    expect(ids).toEqual(["taxexempt.emailSubject", "taxexempt.emailBody", "taxexempt.text"]);
    expect(checkWords("taxexempt.text", "Your order is tax exempt.")).toMatch(/Keep \{order\} and \{date\} and \{link\}/);
    expect(checkWords("taxexempt.emailBody", WORD_DEFS.find((d) => d.id === "taxexempt.emailBody")!.text)).toBeNull();
  });
});

describe("tax exempt on a booking for several days (14:58 deep check V46)", () => {
  it("ticked on day 1: every day of the booking is tax free; the certificate on one day counts for all; the form goes once", async () => {
    const a = await order();
    const b = await order({ eventDate: "2026-12-07" });
    await db.update(schema.orders).set({ paymentGroupId: a }).where(eq(schema.orders.id, a));
    await db.update(schema.orders).set({ paymentGroupId: a }).where(eq(schema.orders.id, b));
    await ensurePriced(a);
    await ensurePriced(b);
    expect((await get(b)).taxCents).toBeGreaterThan(0);
    await setTaxExempt(a, true, "333333", null);
    for (const id of [a, b]) {
      const o = await get(id);
      expect([o.taxExempt, o.exemptNumber, o.taxCents], `day ${id}`).toEqual([true, "EX-333333", 0]);
    }
    expect(h.emails).toHaveLength(1); // one form for the booking, not one per day
    // the certificate attached on day 2 counts for day 1 too
    expect((await attachExemptFile(b, { name: "st-119.1.pdf", type: "application/pdf", bytes: Buffer.from("%PDF-1.4") }, null)).ok).toBe(true);
    const { deliveryBlock } = await import("@/lib/tax-exempt");
    expect(deliveryBlock(await get(a))).toBeNull();
    expect(deliveryBlock(await get(b))).toBeNull();
    // unticked: tax back on every day
    await setTaxExempt(b, false, "", null);
    for (const id of [a, b]) expect((await get(id)).taxCents, `day ${id}`).toBeGreaterThan(0);
  });

  it("ticked after the payment link was sent: the link now asks the tax-free amount; the old taxed amount paid gives a refund note", async () => {
    const id = await order();
    await ensurePriced(id);
    const taxed = (await get(id)).totalCents!;
    expect((await sendPayLinkAction(id)).ok).toBe(true);
    await setTaxExempt(id, true, "", null);
    expect((await sendPayLinkAction(id)).ok).toBe(true);
    expect(h.links.at(-1)).toContain("$215.00 due");
    const { markPaid } = await import("@/lib/orders");
    await markPaid(id, taxed, "sola", "OLDPAGE1"); // the old Sola card page, still at the taxed amount
    const o = await get(id);
    expect(o.paidCents).toBe(taxed);
    expect(o.status).toBe("CONFIRMED");
    const extra = ((taxed - 21500) / 100).toFixed(2);
    expect(o.notes ?? "").toContain(`Paid $${extra} more than the total (sales tax on a tax exempt order): refund the difference.`);
  });
});
