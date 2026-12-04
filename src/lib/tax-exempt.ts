import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderNumber } from "@/lib/order-number";

/*
 * Tax exempt orders (Abraham, Nov 26, 2026, 9:56 / 9:57 PM; Nov 29, 2026, 5:32 and 5:37 PM).
 *  - A "Tax exempt" box on New booking and on every saved order (off by default). Ticked: sales tax is $0 everywhere
 *    the order's money shows (the live total, the saved order, the payment link, invoices and receipts, the order page,
 *    and Bookkeeping, where the sale counts as a tax-exempt sale for its county). Unticked: the tax comes back.
 *  - The 6-digit exempt organization number (EX-######) and the certificate file (the filled-in ST-119.1, or for a
 *    New York government agency such as a public school district, its purchase order or other exemption document),
 *    kept privately with the receipts (book_files).
 *  - Delivery is blocked until the FILE is attached (a number alone is not enough): "Certificate missing" in red.
 *  - "Send certificate form": the blank ST-119.1 with Hup Up Attractions already filled in as the seller, by email
 *    (attached) and text (a link), in Abraham's approved words (editable in Settings > Wording). Sent by itself once
 *    when a tax exempt booking is saved without its file; the button sends it again. Every send is logged.
 */

export { EXEMPT_EXPLAIN, EXEMPT_DETAILS, SEND_FORM_EXPLAIN, CERTIFICATE_MISSING, DELIVERY_BLOCKED } from "@/lib/tax-exempt-words";
import { DELIVERY_BLOCKED } from "@/lib/tax-exempt-words";

export const FORM_PATH = "/forms/hup-up-st-119-1.pdf";
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
const FILE_TYPES: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", heic: "image/heic", webp: "image/webp" };

/**
 * New plan WF-3.3-6 (Dec 3, 2026): what the file really is, from its first bytes (not from its name or what the
 * browser says), so a file named .pdf that is something else is refused.
 */
export function fileKindFromBytes(b: Uint8Array): string | null {
  const s = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (s(0, 5) === "%PDF-") return "application/pdf";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && s(1, 4) === "PNG") return "image/png";
  if (s(0, 4) === "RIFF" && s(8, 12) === "WEBP") return "image/webp";
  if (s(4, 8) === "ftyp" && /^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(s(8, 12))) return "image/heic";
  return null;
}

/** "123456", "EX123456" or "ex-123456" -> "EX-123456"; empty -> null; anything else -> false. */
export function normalizeExemptNumber(raw: string | null | undefined): string | null | false {
  const t = String(raw ?? "").trim();
  if (!t) return null;
  const m = /^(?:EX[\s-]?)?(\d{6})$/i.exec(t);
  return m ? `EX-${m[1]}` : false;
}
export const NUMBER_PROBLEM = "The exempt organization number is 6 digits, for example EX-123456.";

type ExemptOrder = { taxExempt: boolean; exemptFileId: number | null };
export const certificateMissing = (o: ExemptOrder | null | undefined) => Boolean(o?.taxExempt && !o.exemptFileId);
/** Why the order cannot go out for delivery now, or null. */
export const deliveryBlock = (o: ExemptOrder | null | undefined) => (certificateMissing(o) ? DELIVERY_BLOCKED : null);

/** The event day as "Sunday, December 6, 2026". */
export function formDate(iso: string) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

async function audit(userId: number | null, orderId: number, action: string, after: Record<string, unknown>) {
  await db.insert(schema.auditLog).values({ userId, action, entityType: "order", entityId: String(orderId), after }).catch(() => undefined);
}

/**
 * The order's money with or without sales tax: an order already priced is priced again at once (the same delivery and
 * services; the tax at $0, or at the sales tax rate again); one not priced yet is priced with it later (ensurePriced).
 */
export async function repriceTax(orderId: number) {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o || o.totalCents === null) return;
  const { taxOn } = await import("@/lib/pricing");
  const { getSettings } = await import("@/lib/settings");
  const { serviceSumsFor, withServices } = await import("@/lib/order-services");
  // item 51: the delivery zone's own rate when the Owner set one
  const { taxPercentFor } = await import("@/lib/fees-tax");
  const st = await getSettings();
  const rate = o.taxExempt ? "0" : taxPercentFor(o.deliveryZone, st, o.deliveryAddress);
  const sub = o.subtotalCents;
  const fee = o.deliveryFeeCents ?? 0;
  // Books B4 / WF-34 (Main, Dec 3, 2026): untaxed items and an untaxed delivery stay out of the tax here too (both Off = as today)
  const { taxedDelivery } = await import("@/lib/y-options");
  const untaxed = o.taxExempt ? 0 : await (await import("@/lib/orders")).orderUntaxedCents(db, orderId, sub);
  const tax = taxOn(sub - untaxed + taxedDelivery(fee, st as unknown as Record<string, unknown>), rate);
  const w = withServices({ subtotalCents: sub, deliveryFeeCents: fee, taxPercent: rate, taxCents: tax, totalCents: sub + fee + tax }, await serviceSumsFor(orderId));
  await db.update(schema.orders).set({ taxPercent: rate, taxCents: w.taxCents, totalCents: w.totalCents, servicesTaxCents: w.servicesTaxCents, updatedAt: new Date() }).where(eq(schema.orders.id, orderId));
  // New plan CR-12 (switch pricingOrderSpec71, Off = nothing): the document's pricing order
  await (await import("@/lib/price-pipeline")).applyPricingOrderSpec71(db, orderId);
  // New plan WF-37: a sales tax set by hand (taxOverrideOn) wins over the Tax Exempt box until it is taken back
  await (await import("@/lib/tax-override")).reapplyTaxOverride(db, orderId);
}

/**
 * Every day of the booking (deep check 14:58 V46): a booking for several days is one order per day (a payment group);
 * tax exempt, its number and its certificate go on every day, so no day stays taxed or blocked for delivery.
 */
export async function bookingDays(orderId: number): Promise<number[]> {
  const [o] = await db.select({ id: schema.orders.id, gid: schema.orders.paymentGroupId }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return [];
  if (!o.gid) return [o.id];
  const days = await db.select({ id: schema.orders.id, status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.paymentGroupId, o.gid));
  const ids = days.filter((d) => d.status !== "CANCELLED" || d.id === orderId).map((d) => d.id);
  return ids.includes(orderId) ? ids : [orderId, ...ids];
}

/** Tick or untick Tax exempt (and the number) on every day of the booking. Prices each day again. Logged. */
export async function setTaxExempt(orderId: number, on: boolean, numberRaw: string | null | undefined, userId: number | null): Promise<{ ok: boolean; message: string }> {
  const number = normalizeExemptNumber(numberRaw);
  if (number === false) return { ok: false, message: `Not saved. ${NUMBER_PROBLEM}` };
  const [before] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!before) return { ok: false, message: "Order not found." };
  if (before.status === "CANCELLED") return { ok: false, message: "This order is cancelled." };
  const days = await bookingDays(orderId);
  for (const id of days) {
    const [d] = await db.select({ taxExempt: schema.orders.taxExempt }).from(schema.orders).where(eq(schema.orders.id, id)).limit(1);
    await db.update(schema.orders).set({ taxExempt: on, exemptNumber: number, updatedAt: new Date() }).where(eq(schema.orders.id, id));
    if (d && d.taxExempt !== on) await repriceTax(id);
  }
  // the certificate of the booking counts for every day of it
  if (on && before.exemptFileId) await db.update(schema.orders).set({ exemptFileId: before.exemptFileId }).where(inArray(schema.orders.id, days));
  // Books deep check B-15 (Dec 3, 2026): with "Reuse a Customer's Certificate" on (Off to start), the certificate already
  // on file for this customer is attached (for "same number" only when the exempt number matches), so no new form is sent
  let reused: { fileId: number; fromOrder: number } | null = null;
  if (on && !before.exemptFileId && before.customerId) reused = await reuseCertificate(before.customerId, orderId, number, days);
  const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  await audit(userId, orderId, "order.tax_exempt", { taxExempt: on, exemptNumber: number, taxBefore: before.taxCents, taxAfter: after.taxCents, totalBefore: before.totalCents, totalAfter: after.totalCents, days, ...(reused ? { certificateReused: reused } : {}) });
  if (on) await sendFormIfNeeded(orderId, userId);
  const paidNote = after.paidCents > (after.totalCents ?? Infinity) ? " The order is now paid more than its total: refund the difference." : "";
  const reusedNote = reused ? ` The customer's certificate on file (order ${orderNumber(reused.fromOrder)}) is attached.` : "";
  return { ok: true, message: (on ? "Saved: tax exempt, no sales tax." : "Saved: sales tax is charged again.") + reusedNote + paidNote };
}

/**
 * The customer's latest certificate on file (another booking, not cancelled), attached to every day of this booking.
 * "same-number": only from a booking with this exempt number (and only when one is given). Off: nothing.
 */
export async function reuseCertificate(customerId: number, orderId: number, number: string | null, days: number[]): Promise<{ fileId: number; fromOrder: number } | null> {
  const { booksOptionNow } = await import("@/lib/books-options");
  const mode = await booksOptionNow("booksReuseExemptCert");
  if (!mode || (mode === "same-number" && !number)) return null;
  const rows = await db
    .select({ id: schema.orders.id, fileId: schema.orders.exemptFileId, number: schema.orders.exemptNumber })
    .from(schema.orders)
    .where(and(eq(schema.orders.customerId, customerId), sql`${schema.orders.exemptFileId} IS NOT NULL`, sql`${schema.orders.id} <> ${orderId}`))
    .orderBy(sql`${schema.orders.id} DESC`)
    .limit(50);
  const hit = rows.find((r) => r.fileId && (mode === "customer" || r.number === number));
  if (!hit?.fileId) return null;
  await db.update(schema.orders).set({ exemptFileId: hit.fileId, ...(number ? {} : hit.number ? { exemptNumber: hit.number } : {}), updatedAt: new Date() }).where(inArray(schema.orders.id, days));
  return { fileId: hit.fileId, fromOrder: hit.id };
}


/** Attach the certificate file (PDF or photo, up to 4 MB). Logged. */
export async function attachExemptFile(orderId: number, file: { name: string; type: string; bytes: Buffer }, userId: number | null): Promise<{ ok: boolean; message: string }> {
  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  const type = FILE_TYPES[ext] ?? (Object.values(FILE_TYPES).includes(file.type) ? file.type : null);
  if (!type) return { ok: false, message: "Attach a PDF or a photo (JPG, PNG, HEIC)." };
  if (!file.bytes.length) return { ok: false, message: "That file is empty." };
  const real = fileKindFromBytes(file.bytes.subarray(0, 16));
  if (!real) return { ok: false, message: "That file is not a real PDF or photo. Attach the PDF or a photo (JPG, PNG, HEIC) of the certificate." };
  const refused = await (await import("@/lib/upload-screen")).screenUpload(file.bytes, "tax-exempt certificate"); // WF-75
  if (refused) return { ok: false, message: refused };
  if (file.bytes.length > MAX_FILE_BYTES) return { ok: false, message: "Keep the file under 4 MB (a photo can be taken at a smaller size)." };
  const [o] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  const [f] = await db.insert(schema.bookFiles).values({ name: file.name.slice(0, 200), contentType: real, sizeBytes: file.bytes.length, data: file.bytes, createdBy: userId }).returning({ id: schema.bookFiles.id });
  const days = await bookingDays(orderId);
  await db.update(schema.orders).set({ exemptFileId: f.id, updatedAt: new Date() }).where(inArray(schema.orders.id, days)); // every day (V46)
  await audit(userId, orderId, "order.tax_exempt_file", { fileId: f.id, name: file.name, bytes: file.bytes.length, days });
  return { ok: true, message: "Certificate attached. The order can go out for delivery." };
}

export type FormSend = { ok: boolean; message: string; emailed: boolean; texted: boolean };

/**
 * Send the blank ST-119.1 (with Hup Up Attractions as the seller): by email with the PDF attached and by text with its
 * link, in the approved words. Never on Shabbes or Yom Tov (staff are told; the automatic send waits for the button).
 */
export async function sendCertificateForm(orderId: number, userId: number | null, why: "button" | "automatic" = "button", now = new Date()): Promise<FormSend> {
  const { getOrderWithItems } = await import("@/lib/orders");
  const full = await getOrderWithItems(orderId);
  if (!full) return { ok: false, message: "Order not found.", emailed: false, texted: false };
  {
    const { bookingLock } = await import("@/lib/jewish-calendar");
    const { getSettings } = await import("@/lib/settings");
    const lock = bookingLock(now, (await getSettings()) as never);
    if (lock.locked) return { ok: false, message: `Not sent: messages to customers are closed on ${lock.reason}. Send it after ${lock.reason}.`, emailed: false, texted: false };
  }
  const { loadWords, word } = await import("@/lib/customer-words");
  await loadWords();
  const { config } = await import("@/lib/config");
  const link = `${config.siteUrl()}${FORM_PATH}`;
  const vars = { order: orderNumber(orderId), date: formDate(full.order.eventDate), link };
  const email = (full.customer?.email ?? "").trim();
  const phone = full.order.textPhone || full.customer?.phone || "";
  let emailed = false;
  let texted = false;
  if (email) {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    let pdf: Buffer | null = null;
    try {
      pdf = readFileSync(join(process.cwd(), "public", FORM_PATH));
    } catch {
      pdf = null;
    }
    const { sendEmail } = await import("@/lib/notify");
    const body = pdf ? word("taxexempt.emailBody", vars) : `${word("taxexempt.emailBody", vars)}\n\n${link}`;
    emailed = Boolean((await sendEmail(email, word("taxexempt.emailSubject", vars), body, pdf ? [{ filename: "NYS-Form-ST-119.1-Hup-Up-Attractions.pdf", content: pdf.toString("base64") }] : [])).sent);
  }
  if (phone) {
    const { sendSms } = await import("@/lib/notify");
    texted = Boolean((await sendSms(phone, word("taxexempt.text", vars), { kind: "transactional", event: "tax_exempt_form", orderId, customerId: full.customer?.id })).sent);
  }
  if (!emailed && !texted) {
    await audit(userId, orderId, "order.tax_form_not_sent", { why, email: email || null, phone: phone ? `ending ${phone.replace(/\D/g, "").slice(-4)}` : null });
    return { ok: false, message: !email && !phone ? "Not sent: this customer has no email and no phone number. Add one on the customer, then send it." : "Not sent: the email and the text could not be sent. Please try again.", emailed, texted };
  }
  await db.update(schema.orders).set({ exemptFormSentAt: now }).where(eq(schema.orders.id, orderId));
  await audit(userId, orderId, "order.tax_form_sent", { why, emailed, texted, to: email || null, phoneLast4: phone ? phone.replace(/\D/g, "").slice(-4) : null, at: now.toISOString() });
  const how = emailed && texted ? "by email and text" : emailed ? "by email (no text: the number could not get it)" : "by text (no email on the customer)";
  return { ok: true, message: `Certificate form sent ${how}.`, emailed, texted };
}

/** Once by itself: a tax exempt order with no certificate file that was never sent the form. Never throws. */
export async function sendFormIfNeeded(orderId: number, userId: number | null) {
  try {
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
    if (!o || !o.taxExempt || o.exemptFileId || o.exemptFormSentAt || o.status === "CANCELLED") return null;
    // once per booking (V46): not again for its other days
    const days = await bookingDays(orderId);
    if (days.length > 1) {
      const sent = await db.select({ id: schema.orders.id }).from(schema.orders).where(and(inArray(schema.orders.id, days), sql`${schema.orders.exemptFormSentAt} IS NOT NULL`)).limit(1);
      if (sent.length) return null;
    }
    // claim it first, so two saves at the same moment send it once
    const [claimed] = await db
      .update(schema.orders)
      .set({ exemptFormSentAt: new Date() })
      .where(and(eq(schema.orders.id, orderId), sql`${schema.orders.exemptFormSentAt} IS NULL`))
      .returning({ id: schema.orders.id });
    if (!claimed) return null;
    const r = await sendCertificateForm(orderId, userId, "automatic");
    if (!r.ok) await db.update(schema.orders).set({ exemptFormSentAt: null }).where(eq(schema.orders.id, orderId)); // not sent: the button can send it
    return r;
  } catch (e) {
    console.error("[tax exempt] automatic form send", (e as Error).message);
    return null;
  }
}

/**
 * New plan WF-6 (Website-First p.7: "require a reason and permission for manual price/tax override", Dec 3, 2026). With
 * the Owner's switch on, someone who is not the Owner needs the tick "Mark Orders Tax-Exempt", and the certificate
 * number is required (the reason). Off (the default) = as today. Null = allowed, else the message.
 */
export async function taxExemptRefusal(staff: { userId: number | null; role: string }, on: boolean, number: string | null | false | undefined): Promise<string | null> {
  const { getSettings } = await import("@/lib/settings");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (!(st.taxExemptRulesOn === true || st.taxExemptRulesOn === "true")) return null;
  if (staff.role !== "owner") {
    const no = await (await import("@/lib/staff-perms")).actionRefusal(staff as never, "action:taxExempt");
    if (no) return no;
  }
  if (on && (number === null || number === undefined)) return "Enter the tax exempt certificate number (it is required for a tax-exempt order).";
  return null;
}
