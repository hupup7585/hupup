"use server";

import { alertSharedPhoneOrder } from "@/lib/shared-phones";

import { ensurePriced, pricingProblem } from "@/lib/order-pricing";

import { headers } from "next/headers";
import { recordBookingConsents } from "@/lib/booking-consent";
import { revalidatePath } from "next/cache";
import { asc, eq, sql } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { applyLaserPools, getUsage, bookableQty, laserPoolInfo, pickupDateFor } from "@/lib/availability";
import { getSettings } from "@/lib/settings";
import { checkEventDate, dayInfo } from "@/lib/jewish-calendar";
import { holidayWeek } from "@/lib/holiday-rentals";
import { staffMutze } from "@/lib/staff-mutze";
import { addDays, isValidISO, todayISO } from "@/lib/dates";
import { createOrderWithItems, getOrderWithItems, minutesFromNow, orderNumber, PAYMENT_HOLD_MINUTES, POS_LINK_HOLD_MINUTES } from "@/lib/orders";
import { parseMoneyToCents } from "@/lib/money";
import { toE164 } from "@/lib/phone";
import { payPageLink, recordTermsAcceptance } from "@/lib/rental-terms";

const TERMS_VIA = ["phone", "text", "email", "in_person"] as const;
import { sendOrderText } from "@/lib/notify";
import { BUSINESS_NAME } from "@/lib/config";
import { dualDate } from "@/lib/dual-date";
import { linkHoldMinutes } from "@/lib/settings";

/**
 * How many of each item can still be booked for this date (New booking's big "3 available"), worked out for the
 * booking's real days (Nov 28, 2026): Thursday to Sunday keeps it until Monday, a Mutze Shabbes booking until Sunday,
 * so the number is exactly what the stock check allows when the booking is saved.
 */
export async function availabilityFor(date: string, thuSun = false) {
  const me = await requireAdmin();
  if (!isValidISO(date)) return {};
  // Main proof 4, A259 (overbookingMode "never" = no extras, the numbers as today): the Owner's listed sub-rent units
  const extras = (await import("@/lib/overbooking")).overbookExtras((await getSettings()) as unknown as Record<string, unknown>, me.role);
  // counted as the save counts it: the item's units plus its extra units (never more than the save allows)
  return availabilityCounts(date, thuSun, extras);
}

async function availabilityCounts(date: string, thuSun: boolean, extras: Map<number, number>): Promise<Record<string, number>> {
  const prods = (await db.select().from(schema.products).where(eq(schema.products.active, true)).orderBy(asc(schema.products.id))).map((p) => ({ ...p, quantity: p.quantity + (extras.get(p.id) ?? 0) }));
  const s = await getSettings();
  const mutze = checkEventDate(date, s).ok ? null : staffMutze(date, s as never);
  const thursday = new Date(`${date}T12:00:00Z`).getUTCDay() === 4;
  // Deep check Nov 30 W: as the quote and the booking (S14), no Thursday to Sunday in Chanukah / Chol Hamoed weeks
  const thuSunOk = thuSun && thursday && Boolean(s.offerThuSunOn) && !(await import("@/lib/holiday-rentals")).thuSunBlocked(date, s as never, (iso) => dayInfo(iso, s).closed);
  const pickup = thuSunOk ? addDays(date, 4) : mutze?.ok ? mutze.pickupDate : pickupDateFor(date, s);
  // Main's audit (Dec 3, 2026): with accessories or cleaning days on, the number is the save's own check (checkBookable),
  // so an item never shows free and is then refused; with both off, the quick count below gives the same number
  const st = s as unknown as Record<string, unknown>;
  if (st.accessoryStockCheck === true || st.rentalBuffersOn === true) {
    const { checkBookable } = await import("@/lib/availability");
    return Object.fromEntries(await Promise.all(prods.map(async (p) => [p.id, await checkBookable(p.id, p.quantity, date, db, pickup)] as const)));
  }
  const usage = await getUsage(date, pickup);
  applyLaserPools(usage, await laserPoolInfo()); // shared laser gun packs (Nov 24, 2026)
  return Object.fromEntries(prods.map((p) => [p.id, bookableQty(p.quantity, usage, p.id, date, pickup)]));
}

/** New plan WF-4.4-5: the nearest options for an item with none free that day (switch posAlternativesOn, Off = null). */
export async function alternativesFor(productId: number, date: string) {
  await requireAdmin();
  if (!Number.isInteger(productId) || productId <= 0 || productId > 2147483647 || !isValidISO(date)) return null;
  return (await import("@/lib/pos-alternatives")).posAlternatives(productId, date);
}

export type CalendarDay = { date: string; hebrew: string; hebrewHe: string; names: string[]; closed: boolean; reason: string | null; closesAtLabel: string | null; /** Chanukah or Chol Hamoed week (Nov 24, 2026: light blue on the calendar) */ holidayWeek?: "chanukah" | "cholHamoed" | null; /** Closed Saturday that staff can book for Saturday night (Mutze Shabbes, Nov 26, 2026) */ mutze?: boolean };
export type DateCheck = { ok: boolean; message: string | null; pickupWarning: string | null; pickup: string; day: CalendarDay; /** Mutze Shabbes by staff (Nov 26, 2026): the delivery and pickup times for this Saturday night */ mutze?: { deliveryLabel: string; pickupLabel: string } };

// Staff screen: Hebrew-letter holiday names (Abraham); days without one keep the calendar name
const plainDay = (d: ReturnType<typeof dayInfo>): CalendarDay => ({ date: d.date, hebrew: d.hebrew, hebrewHe: d.hebrewHe, names: d.namesYi, closed: d.closed, reason: d.reasonYi ?? d.reason, closesAtLabel: d.closesAtLabel, holidayWeek: holidayWeek(d.date) });

/** Jewish-calendar info for the POS: the coming days, and the selected event date. */
export async function calendarFor(start: string, days = 14): Promise<CalendarDay[]> {
  await requireAdmin();
  if (!isValidISO(start)) return [];
  const cal = await getSettings();
  return Array.from({ length: Math.min(days, 60) }, (_, i) => {
    const d = plainDay(dayInfo(addDays(start, i), cal));
    return d.closed && staffMutze(d.date, cal as never).ok ? { ...d, mutze: true } : d;
  });
}

export async function checkDateFor(date: string): Promise<DateCheck | null> {
  await requireAdmin();
  if (!isValidISO(date)) return null;
  const cal = await getSettings();
  const c = checkEventDate(date, cal);
  // Mutze Shabbes by staff every week (Abraham, Nov 26, 2026, 8:34 PM): a Saturday is open for Saturday night
  const m = c.ok ? null : staffMutze(date, cal as never);
  if (m?.ok) return { ok: true, message: null, pickupWarning: null, pickup: m.pickupDate, day: plainDay(c.day), mutze: { deliveryLabel: m.deliveryLabel, pickupLabel: m.pickupLabel } };
  return { ok: c.ok, message: c.message, pickupWarning: c.pickupWarning, pickup: pickupDateFor(date, cal), day: plainDay(c.day) };
}

export type PosResult = { ok: boolean; message: string; orderId?: number; /** Credit card by staff: Sola's secure card page for this order */ cardUrl?: string; cardCents?: number };

/** The live total on the booking screen (Nov 24, 2026): the same math the saved booking gets. */
export async function quoteAction(input: { date: string; items: Record<string, number>; phone: string; address: string; thuSun: boolean; taxExempt?: boolean; setup?: boolean; discount?: { type: string; value: string; afterDelivery?: boolean; reason?: string } | null }): Promise<(import("@/lib/order-pricing").BookingQuote & { setup?: { name: string; cents: number }; discountCents?: number; discountProblem?: string }) | null> {
  const q0 = await quoteCore(input);
  // Add Discount (Abraham, Dec 2, 2026): the live total with the discount typed on New Booking
  return q0 ? (await import("@/lib/order-discounts")).quoteWithDiscount(q0, input.discount) : q0;
}

async function quoteCore(input: { date: string; items: Record<string, number>; phone: string; address: string; thuSun: boolean; taxExempt?: boolean; setup?: boolean }): Promise<(import("@/lib/order-pricing").BookingQuote & { setup?: { name: string; cents: number } }) | null> {
  await requireAdmin();
  if (!isValidISO(input.date)) return null;
  const s = await getSettings();
  // Deep check Nov 28 S14: never in a Chanukah or Chol Hamoed week (no offers then, Abraham, Nov 18, 2026), so the
  // booking is never held to Monday at a one-day price
  const thuSun = Boolean(input.thuSun) && Boolean(s.offerThuSunOn) && new Date(`${input.date}T12:00:00Z`).getUTCDay() === 4 && !(await import("@/lib/holiday-rentals")).thuSunBlocked(input.date, s as never, (iso) => dayInfo(iso, s).closed);
  const { quoteBooking } = await import("@/lib/order-pricing");
  const q = await quoteBooking({
    items: Object.entries(input.items).map(([id, qty]) => ({ productId: Number(id), qty: Number(qty) })),
    eventDate: input.date,
    thuSun,
    phone: input.phone ? toE164(input.phone) : null,
    address: input.address.trim() || null,
    taxExempt: Boolean(input.taxExempt),
  });
  // Setup (Abraham, Dec 1, 2026, 1:45 PM ET): the Owner's Setup service, the same math the saved order gets (one sales
  // tax on rentals + delivery + Setup when the service is taxable)
  if (!input.setup) return q;
  const { setupService, quoteWithSetup } = await import("@/lib/setup-addon");
  // Payments decision Y47 (On to start = today): Setup offered in Admin New booking
  const svc = (await (await import("@/lib/money-alternatives")).setupOfferedOn("admin")) ? await setupService() : null;
  const count = Object.values(input.items).reduce((n, v) => n + Math.max(0, Number(v) || 0), 0);
  // inside or outside Kiryas Joel (Abraham, Dec 1, 2026, 3:53 PM ET): the delivery check for the address typed; none yet = KJ
  return svc ? quoteWithSetup(q, svc, count, await (await import("@/lib/setup-addon")).setupInKj(input.address)) : q;
}

export async function createBookingAction(input: {
  date: string;
  items: Record<string, number>;
  name: string;
  phone: string;
  email: string;
  address: string;
  deliveryTime: string;
  notes: string;
  payment: "link" | "card" | "cash" | "check" | "later" | "hold";
  amountPaid: string;
  /** Put on hold (Abraham, Nov 26, 2026, 11:19 PM): a length (amount + minutes/hours/days) or an exact end (Eastern) */
  holdAmount?: string;
  holdUnit?: string;
  holdDate?: string;
  holdTime?: string;
  /** How the customer accepted the Terms and Conditions (required). */
  termsVia: string;
  /** The two optional text-consent boxes (both unchecked by default; never required) */
  smsTransactional?: boolean;
  smsMarketing?: boolean;
  /** Tax exempt (Abraham, Nov 26, 2026, 9:56 PM; Nov 29, 5:32 PM): no sales tax; the number and the certificate file
   *  (base64, PDF or photo) are optional here and can be added on the order page; no delivery until the file is there */
  taxExempt?: boolean;
  exemptNumber?: string;
  exemptFile?: { name: string; type: string; base64: string } | null;
  /** Card payment: the card's billing address (delivery, home or typed) (Abraham, Nov 29, 2026, 8:43 PM) */
  billing?: import("@/lib/billing-address").BillingInput | null;
  /** Thursday to Sunday (Abraham, Nov 17, 2026): delivered Thursday, picked up Monday, 1.5 times the rental */
  thuSun?: boolean;
  /** Setup (Abraham, Dec 1, 2026): add the Owner's Setup service from Admin > Services to the order */
  setup?: boolean;
  /** Add Discount (Abraham, Dec 2, 2026): dollars or percent on the whole order, before or after delivery, with a reason */
  discount?: { type: string; value: string; afterDelivery?: boolean; reason?: string } | null;
  /** New plan WF-4.4-9: staff read the order back to the customer and ticked Confirmed (needed while posReadBackOn is on) */
  readBackConfirmed?: boolean;
  /** New plan A458: the setup surface staff picked (sent only while surfaceAccessoriesOn is On; "" = none) */
  surface?: string;
}): Promise<PosResult> {
  {
    // Abraham, Nov 14, 2026: no booking on Shabbes or Yom Tov (candle lighting until Rabbeinu Tam)
    const { bookingLock } = await import("@/lib/jewish-calendar");
    const { getSettings } = await import("@/lib/settings");
    const lock = bookingLock((await import("@/lib/clock")).calendarNow(), await getSettings());
    // Admin bug 5 (Z15): written "Shabbos" on this Admin screen
    const { writtenShabbos } = await import("@/lib/written-shabbos");
    if (lock.locked) return { ok: false, message: writtenShabbos(`Booking is closed on ${lock.reason}. It opens again after ${lock.reason}.`) } as PosResult;
  }
  const session = await requireAdmin();
  const { normalizeExemptNumber, NUMBER_PROBLEM } = await import("@/lib/tax-exempt");
  const exemptNumber = input.taxExempt ? normalizeExemptNumber(input.exemptNumber) : null;
  if (exemptNumber === false) return { ok: false, message: `Not booked. ${NUMBER_PROBLEM}` };
  if (input.taxExempt) {
    const noExempt = await (await import("@/lib/tax-exempt")).taxExemptRefusal(session, true, exemptNumber);
    if (noExempt) return { ok: false, message: `Not booked. ${noExempt}` };
  }
  if (!isValidISO(input.date)) return { ok: false, message: "Pick an event date." };
  // decided item A17 (Off): the Owner may book a past day when the switch is on (logged below)
  const pastNo = (await import("@/lib/past-booking")).pastDateRefusal(input.date, todayISO(), session.role, (await getSettings()) as unknown as Record<string, unknown>);
  if (pastNo) return { ok: false, message: pastNo };
  const dateCheck = checkEventDate(input.date, await getSettings());
  // Mutze Shabbes by staff every week (Abraham, Nov 26, 2026, 8:34 PM): Saturday night, delivered after Shabbes,
  // picked up Sunday morning, one day's price. Only staff here; the phone and the website keep their own rules.
  const mutze = dateCheck.ok ? null : staffMutze(input.date, (await getSettings()) as never);
  if (!dateCheck.ok && !mutze?.ok) return { ok: false, message: dateCheck.message ?? "We're closed on that day." };
  const items = Object.entries(input.items)
    .map(([id, qty]) => ({ productId: Number(id), qty: Number(qty) }))
    .filter((i) => i.qty !== 0);
  // Code audit L8: whole numbers 1 to 99 only (1.5 or "abc" used to crash with a raw error)
  if (items.some((i) => !Number.isInteger(i.qty) || i.qty < 1 || i.qty > 99 || !Number.isInteger(i.productId))) return { ok: false, message: "Each quantity must be a whole number from 1 to 99." };
  if (!items.length) return { ok: false, message: "Add at least one item." };
  if (!input.name.trim()) return { ok: false, message: "Enter the customer's name." };
  {
    const noReadBack = (await import("@/lib/read-back")).readBackRefusal(((await getSettings()) as unknown as Record<string, unknown>).posReadBackOn, input.readBackConfirmed);
    if (noReadBack) return { ok: false, message: noReadBack };
    // New plan WF-6-8: the Owner's minimum order (switch, Off = as today)
    const { minOrderProblem, rentalsCents, minOrderOnTotal } = await import("@/lib/order-thresholds");
    const stMin = (await getSettings()) as unknown as Record<string, unknown>;
    // Main proof 3: the minimum for the event's town or ZIP (minOrderByArea) and, with minOrderMeasure "total", the
    // booking's total (Off / empty = today: the rentals against one minimum)
    const totalCents = minOrderOnTotal(stMin) ? ((await quoteCore({ date: input.date, items: input.items, phone: input.phone, address: input.address, thuSun: Boolean((input as { thuSun?: boolean }).thuSun), taxExempt: Boolean((input as { taxExempt?: boolean }).taxExempt) }).catch(() => null))?.totalCents ?? null) : null;
    const under = minOrderProblem(stMin, await rentalsCents(items), { address: input.address, totalCents });
    if (under) return { ok: false, message: under };
  }
  const termsOn = await (await import("@/lib/terms-scope")).termsOnFor("booking"); // WB-49
  if (termsOn && !TERMS_VIA.includes(input.termsVia as (typeof TERMS_VIA)[number])) return { ok: false, message: "Choose how the customer accepted the Terms and Conditions." };
  const phone = input.phone ? toE164(input.phone) : null;
  if (input.phone && !phone) return { ok: false, message: "Phone number doesn't look right." };
  {
    // new plan A478 / CR-A-478 (customerBlockOn, Off): a blocked customer is booked by the Owner only
    const blocked = await (await import("@/lib/customer-profile")).blockedBookingRefusal(phone, session.role, (await getSettings()) as unknown as Record<string, unknown>);
    if (blocked) return { ok: false, message: blocked };
  }
  if (input.payment === "link" && !phone) return { ok: false, message: "A phone number is needed to text a payment link." };
  // a payment choice the Owner switched off on New booking cannot be used (settings plan, step 4)
  {
    const { POS_PAY_CHOICES, posPayChoicesOff } = await import("@/lib/pos-pay-choices");
    if (posPayChoicesOff((await getSettings()).posPayChoicesOff).includes(input.payment)) {
      const name = POS_PAY_CHOICES.find(([k]) => k === input.payment)?.[1] ?? input.payment;
      return { ok: false, message: `${name} is switched off for New booking. Choose another payment, or ask the Owner to switch it on.` };
    }
  }

  // Deliveries bug 1 (Nov 24, 2026, order 1068): delivery always applies, so no booking with an address that can't be
  // priced (no town or zip, outside every zone), whatever the payment
  {
    const { addressProblem } = await import("@/lib/order-pricing");
    const problem = await addressProblem(input.address.trim() || null, await getSettings(), input.date);
    if (problem) return { ok: false, message: `Not booked. ${problem}` };
  }
  const paidCents = input.payment === "cash" || input.payment === "check" ? parseMoneyToCents(input.amountPaid) ?? 0 : 0;
  // Setup (Abraham, Dec 1, 2026): only with the Owner's Setup service (a price in Admin > Services); checked before saving
  if (input.setup && !(await (await import("@/lib/money-alternatives")).setupOfferedOn("admin"))) return { ok: false, message: "Not booked. Setup is turned off for Admin bookings (Admin setting: Setup Offered in Admin New Booking). Take Setup off and book again." };
  const setupSvc = input.setup ? await (await import("@/lib/setup-addon")).setupService() : null;
  if (input.setup && !setupSvc) return { ok: false, message: "Not booked. Setup has no price yet: the Owner adds a Setup service with its price in Admin > Services." };
  // Add Discount (Abraham, Dec 2, 2026): checked before anything is saved (who may, and the amount or percent)
  const wantDiscount = input.discount && String(input.discount.value ?? "").trim() ? input.discount : null;
  let discountMax: number | null = null;
  if (wantDiscount) {
    const D = await import("@/lib/order-discounts");
    const p = D.parseDiscount({ type: wantDiscount.type, value: wantDiscount.value, afterDelivery: wantDiscount.afterDelivery, reason: wantDiscount.reason });
    if (!p.ok) return { ok: false, message: `Not booked. Discount: ${p.message}` };
    const stD = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
    const no = D.discountReasonRefusal(stD, p.spec.reason) ?? (await D.discountRefusal(session, stD, p.spec.type === "amount" ? p.spec.amountCents : undefined));
    if (no) return { ok: false, message: `Not booked. ${no}` };
    const own = session.role === "owner";
    discountMax = own ? null : parseMoneyToCents(String(stD.officeDiscountMax ?? "").replace(/[$,\s]/g, "")) || null;
  }
  // Put on hold: the end is checked before anything is saved
  let holdEnd: Date | null = null;
  if (input.payment === "hold") {
    const { HoldError, holdEndFrom } = await import("@/lib/staff-hold");
    try {
      holdEnd = await holdEndFrom({ amount: input.holdAmount, unit: input.holdUnit, date: input.holdDate, time: input.holdTime });
    } catch (e) {
      if (e instanceof HoldError) return { ok: false, message: `Not booked. ${e.message}` };
      throw e;
    }
  }
  // Credit card by staff (Nov 24, 2026): typed on Sola's secure page, never on ours; Sola's webhook marks it paid
  let bill: { choice: string; fields: import("@/lib/billing-address").BillingFields } | null = null;
  if (input.payment === "card") {
    const { onlinePaymentReady, PAYMENT_UNAVAILABLE } = await import("@/lib/sola");
    if (!onlinePaymentReady()) return { ok: false, message: `${PAYMENT_UNAVAILABLE.replace("Please call us.", "")}Card payments need SOLA_PAYMENTSITE_NAME in Vercel.`.trim() };
    // The card's billing address (Abraham, Nov 29, 2026, 8:43 PM): the delivery address, the customer's saved home
    // address, or typed; nothing is booked until one is chosen
    const phoneNow = input.phone ? toE164(input.phone) : null;
    const [saved] = phoneNow ? await db.select({ address: schema.customers.address }).from(schema.customers).where(eq(schema.customers.phone, phoneNow)).limit(1) : [];
    const r0 = (await import("@/lib/billing-address")).resolveBilling(input.billing, input.address || null, saved?.address ?? null);
    if ("problem" in r0) return { ok: false, message: `Not booked. ${r0.problem}` };
    bill = r0;
  }
  // Hark's Admin list 1-3 (Nov 26, 2026): cash or check taken now goes through the same payment step as every other
  // payment, so it is in Bookkeeping, and a booking paid less than its total is marked Needs attention (never confirmed)
  const paysNow = paidCents > 0;
  const status = input.payment === "hold" ? "ON_HOLD" : input.payment === "link" || input.payment === "card" || paysNow ? "PENDING_PAYMENT" : "CONFIRMED";

  // Thursday to Sunday: only while the offer is on, and only for a Thursday (pickup Monday)
  const s = await getSettings();
  const holdMin = await linkHoldMinutes("admin"); // Admin New booking link hold, its own setting (25)
  // Deep check Nov 28 S14: never in a Chanukah or Chol Hamoed week (no offers then, Abraham, Nov 18, 2026), so the
  // booking is never held to Monday at a one-day price
  const thuSun = Boolean(input.thuSun) && Boolean(s.offerThuSunOn) && new Date(`${input.date}T12:00:00Z`).getUTCDay() === 4 && !(await import("@/lib/holiday-rentals")).thuSunBlocked(input.date, s as never, (iso) => dayInfo(iso, s).closed);
  const r = await createOrderWithItems({
    ...(thuSun ? { pickupDate: addDays(input.date, 4) } : mutze?.ok ? { pickupDate: mutze.pickupDate } : {}),
    items,
    eventDate: input.date,
    channel: "POS",
    status,
    holdExpiresAt: holdEnd ?? (input.payment === "link" || input.payment === "card" ? minutesFromNow(holdMin) /* New booking link (Abraham, Nov 13, 2026: 25 minutes) */ : null),
    customer: { name: input.name.trim(), phone, email: input.email.trim() || null, address: input.address.trim() || null },
    deliveryTime: input.deliveryTime || (mutze?.ok ? mutze.deliveryLabel : null),
    notes: mutze?.ok ? [`Mutze Shabbos: ${mutze.deliveryLabel.replace("Mutze Shabbos, d", "D")}; pickup ${mutze.pickupLabel}.`, input.notes].filter(Boolean).join(" ") : input.notes || null,
    paymentMethod: null,
    paidCents: 0, // recorded just below with markPaid (Bookkeeping, full or short)
    ...(input.surface ? { surface: input.surface } : {}), // A458 (surfaceAccessoriesOn, Off = ignored): free accessories for the surface
    overbookRole: session.role, // Main proof 4, A259 (overbookingMode "never" = ignored, today)
  });
  if (!r.ok) {
    if ("previewGuard" in r) return { ok: false, message: (await import("@/lib/preview-write-guard")).PREVIEW_WRITE_MESSAGE }; // WF-4
    if (r.reason === "unavailable" && r.message) return { ok: false, message: `Not enough units available for ${dualDate(input.date)}: ${r.message}. Refresh availability.` };
    if (r.reason === "unavailable") return { ok: false, message: `Not enough units available for ${dualDate(input.date)} (only ${r.free} left of one item). Refresh availability.` };
    if (r.reason === "needs_maze") return { ok: false, message: "Not booked. The additional laser gun packs go only with an inflatable maze on the same booking." };
    return { ok: false, message: "Could not create the booking." };
  }
  // Placed By (Abraham, Nov 30, 2026, 10:49 PM ET): the signed-in staff member who made it, saved now, never edited
  await db.update(schema.orders).set({ createdByStaffId: session.userId ?? null, createdByRole: session.role, createdByName: session.name ?? null }).where(eq(schema.orders.id, r.orderId));
  if (input.date < todayISO()) await db.insert(schema.auditLog).values({ userId: session.userId ?? null, action: "order.past_day_booking", entityType: "order", entityId: String(r.orderId), after: { eventDate: input.date, bookedOn: todayISO(), at: "new booking" } }); // decided item A17
  // Tax exempt: set before ANY pricing (deep check Nov 30 W: a cash or check taken now priced the order, tax included,
  // before the flag was written, so the tax-free amount staff took counted as short and the books showed a taxed sale)
  if (input.taxExempt) {
    await db.update(schema.orders).set({ taxExempt: true, exemptNumber: exemptNumber || null }).where(eq(schema.orders.id, r.orderId));
    await db.insert(schema.auditLog).values({ userId: session.userId ?? null, action: "order.tax_exempt", entityType: "order", entityId: String(r.orderId), after: { taxExempt: true, exemptNumber: exemptNumber || null, at: "new booking" } });
  }
  // Setup: an order service like one added in Edit Order, before any pricing or payment, so it is in the sales tax, the
  // total, the card page, the payment link, cash or check taken now, texts, emails, the invoice and the order page
  if (setupSvc) {
    const { addService } = await import("@/lib/order-services");
    // Setup's price (Abraham, Dec 1, 2026, 3:49 PM ET): first item + each additional item, from Admin > Services
    const { setupPriceFor, setupInKj } = await import("@/lib/setup-addon");
    const cents = setupPriceFor(setupSvc, items.reduce((n, i) => n + i.qty, 0), await setupInKj(input.address));
    await addService(r.orderId, { name: setupSvc.name, amount: (cents / 100).toFixed(2), taxable: setupSvc.taxable }, session.userId ?? null);
  }
  // Offers need the customer on the order (4th Sunday free counts their Sundays): the rentals total again
  {
    const { refreshOrderTotals } = await import("@/lib/orders");
    await refreshOrderTotals(r.orderId);
  }
  // Add Discount (Abraham, Dec 2, 2026): after any offer or promo (it counts on what is left), before the price, the
  // payment link, the card page or a payment, so every one of them shows the discounted total
  let discountNote = "";
  if (wantDiscount) {
    try {
      const d = await (await import("@/lib/order-discounts")).addDiscount(r.orderId, { type: wantDiscount.type, value: wantDiscount.value, afterDelivery: wantDiscount.afterDelivery, reason: wantDiscount.reason }, session.userId ?? null, { maxCents: discountMax });
      discountNote = ` Discount of $${(d.cents / 100).toFixed(2)} added.`;
    } catch (e) {
      discountNote = ` The discount was not added: ${e instanceof Error ? e.message : "something went wrong"} Add it on the order page.`;
    }
  }
  // Code audit M5 (Nov 24, 2026): a cash, check or pay-later booking is confirmed right away, so it gets its units now
  if (status === "CONFIRMED") await (await import("@/lib/units")).assignUnits(r.orderId);
  // Cash or check taken now (Admin list 1-3): paid in full confirms it (and assigns units); less is Needs attention
  if (paysNow) {
    // Deep check A1 (Nov 27, 2026): price the order (items, delivery, tax) BEFORE the payment is recorded, so paying
    // the items only is "paid less" (Needs attention), and a full payment is booked as rentals + delivery + tax
    // (never as a tip). Not priced: the payment is kept, and the order waits for staff (never confirmed).
    const pricedFirst = await ensurePriced(r.orderId);
    // Deep check 0600 M70: not priced: the order goes to Needs attention BEFORE the money is recorded, so the payment
    // can never confirm it against the items alone; the cash is still recorded (it was taken)
    if (!pricedFirst) {
      await db
        .update(schema.orders)
        .set({ status: "NEEDS_ATTENTION", notes: sql`COALESCE(${schema.orders.notes}, '') || ${`Payment recorded before the order could be priced (${(await pricingProblem(r.orderId)) ?? "no price yet"}): check the total and Bookkeeping. `}`, updatedAt: new Date() })
        .where(eq(schema.orders.id, r.orderId));
    }
    const { markPaid } = await import("@/lib/orders");
    await markPaid(r.orderId, paidCents, input.payment, null, { book: { userId: session.userId ?? null } }); // B-45: who recorded it
    await db.insert(schema.auditLog).values({ userId: session.userId ?? null, action: "order.payment_recorded", entityType: "order", entityId: String(r.orderId), after: { cents: paidCents, method: input.payment, at: "new booking" } });
  }

  // Log the customer's acceptance of the Terms, as chosen by staff (only while the Terms flow is on).
  const reqHeaders = await headers();
  const termsOnNow = await (await import("@/lib/terms-scope")).termsOnFor("booking"); // WB-49
  const shown = termsOnNow ? await (await import("@/lib/terms-scope")).termsToRecord() : null;
  if (termsOnNow && shown) await recordTermsAcceptance({
    orderId: r.orderId,
    phone,
    // The staff member's device (who entered it is userId); the customer's own channel is in the method
    ip: (reqHeaders.get("x-forwarded-for") || "").split(",")[0].trim() || null,
    userAgent: reqHeaders.get("user-agent")?.slice(0, 500) ?? null,
    termsVersion: shown.version,
    termsText: shown.text,
    method: `staff_${input.termsVia}` as "staff_phone",
    acceptanceStatement: `Staff recorded that the customer accepted the Terms and Conditions by ${input.termsVia.replace("_", " ")} for reservation #${orderNumber(r.orderId)}`,
    userId: session.userId ?? null,
  });
  // Text consent the staff member checked after reading the approved wording to the customer
  const consents = await recordBookingConsents({
    phone,
    transactional: input.smsTransactional === true,
    marketing: input.smsMarketing === true,
    source: "pos",
    orderId: r.orderId,
    userId: session.userId ?? null,
    ip: (reqHeaders.get("x-forwarded-for") || "").split(",")[0].trim() || null,
    userAgent: reqHeaders.get("user-agent")?.slice(0, 500) ?? null,
  });
  let message = `Booked order number ${orderNumber(r.orderId)}.${discountNote}`;
  if (holdEnd) {
    const { holdUntilLabel } = await import("@/lib/staff-hold");
    message = `Order number ${orderNumber(r.orderId)}: ${holdUntilLabel(holdEnd)}. The items are reserved until then; book it from the order page.`;
    await db.insert(schema.auditLog).values({ userId: session.userId ?? null, action: "order.staff_hold", entityType: "order", entityId: String(r.orderId), after: { status: "ON_HOLD", holdExpiresAt: holdEnd, at: "new booking" } });
  }
  if (consents.stopped) message += " Text consent wasn't saved: this number replied STOP (the customer can text START to get texts again).";
  // Price the booking (items + delivery + tax) so the link and every total include delivery and tax
  // Tax exempt: set before pricing, so the total, the link and the books have no sales tax; the certificate file is
  // attached right away when staff chose one (else the order shows Certificate missing and the form goes out below)
  if (input.taxExempt) {
    if (input.exemptFile?.base64) {
      const { attachExemptFile } = await import("@/lib/tax-exempt");
      const a = await attachExemptFile(r.orderId, { name: input.exemptFile.name, type: input.exemptFile.type, bytes: Buffer.from(input.exemptFile.base64, "base64") }, session.userId ?? null);
      if (!a.ok) message += ` Certificate not attached: ${a.message} Attach it on the order page.`;
    }
  }
  const priced = await ensurePriced(r.orderId);
  let cardUrl: string | undefined;
  let cardCents: number | undefined;
  if (input.payment === "card") {
    if (!priced) message += ` Card not charged: ${(await pricingProblem(r.orderId)) ?? "the order has no price yet."}`;
    else {
      const { paymentLink } = await import("@/lib/sola");
      const full = await getOrderWithItems(r.orderId);
      const { prefillFor } = await import("@/lib/pay-prefill");
      // Books request B-20 (Dec 3, 2026): with deposits active the card page asks the deposit (worked out here), else the total
      const total = full!.order.totalCents ?? full!.order.subtotalCents;
      const DR = await import("@/lib/deposit-rules");
      const depSt = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
      const charge = DR.cardOfferCents(full!.order, total, depSt);
      const link = paymentLink({ orderId: r.orderId, amountCents: charge, prefill: prefillFor(full!, [full!], `#${orderNumber(r.orderId)}`), billing: bill?.fields ?? null });
      if (link) {
        cardUrl = link;
        await db.insert(schema.auditLog).values({ userId: session.userId ?? null, action: "order.card_billing", entityType: "order", entityId: String(r.orderId), after: { billingChoice: bill?.choice ?? null, billing: bill?.fields ?? null, at: "new booking", ...(charge < total ? { depositCents: charge } : {}) } });
        cardCents = charge;
        if (charge < total) message += ` The card page asks the deposit, $${(charge / 100).toFixed(2)}; the rest, $${((total - charge) / 100).toFixed(2)}, is due by ${DR.writtenDay(DR.balanceDueDate(full!.order.eventDate, depSt))}.`;
        message += ` Open the secure card page and enter the card. The order shows Paid as soon as Sola approves it (held for ${holdMin} minutes).`;
      } else message += " Card page not available: SOLA_PAYMENTSITE_NAME is missing in Vercel.";
    }
  } else if (input.payment === "link" && phone && !priced) {
    message += ` Payment link not sent. ${(await pricingProblem(r.orderId)) ?? ""}`;
  } else if (input.payment === "link" && phone) {
    const full = await getOrderWithItems(r.orderId);
    const link = payPageLink(r.orderId); // review-and-pay page: Terms box, then Sola
    const sent = await sendOrderText({
      phone,
      email: input.email || null,
      subject: `${BUSINESS_NAME} order #${orderNumber(r.orderId)} payment link`,
      // New plan item 33 (Dec 2, 2026): the Owner's words (Settings > Wording, Payment link texts), today's words to start
      body: await (async () => {
        const { loadWords, word } = await import("@/lib/customer-words");
        await loadWords();
        const dateOf = await (await import("@/lib/message-dates")).dateFor("staff_pay_link");
        return word("paylinktext.newBooking", { number: orderNumber(r.orderId), date: dateOf(input.date), amount: ((full!.order.totalCents ?? full!.order.subtotalCents) / 100).toFixed(2), minutes: holdMin, link });
      })(),
      orderId: r.orderId,
      customerId: full?.customer?.id ?? null,
      userId: session.userId ?? null,
      event: "staff_payment_link",
    });
    message += sent.texted ? ` Payment link texted (held for ${holdMin} minutes).` : sent.emailed ? ` No text consent: payment link emailed (held for ${holdMin} minutes).` : ` Payment link not texted: ${sent.message}`;
  }
  // A number two directory entries share (Abraham, Nov 22, 2026): alert him right away
  await alertSharedPhoneOrder({ phone: phone ?? null, name: input.name, address: input.address, orderIds: [r.orderId], source: "staff" }).catch((e) => console.error("shared number alert", e));
  revalidatePath("/admin", "layout");
  // Tax exempt saved without its certificate file: the blank form goes to the customer once, by itself (Abraham, 5:37 PM)
  if (input.taxExempt) {
    const { sendFormIfNeeded, CERTIFICATE_MISSING } = await import("@/lib/tax-exempt");
    const [now] = await db.select({ fileId: schema.orders.exemptFileId }).from(schema.orders).where(eq(schema.orders.id, r.orderId)).limit(1);
    if (!now?.fileId) {
      const sent = await sendFormIfNeeded(r.orderId, session.userId ?? null);
      message += ` Tax exempt: ${CERTIFICATE_MISSING.toLowerCase()} (no delivery until it is attached).${sent?.ok ? ` ${sent.message}` : sent ? ` Form not sent: ${sent.message}` : ""}`;
    }
  }
  // Main proof 3 (packageExtrasOn, Off = nothing): staff reminders for a package's optional add-ons and its service
  {
    const ids = items.map((i) => i.productId);
    const { inArray } = await import("drizzle-orm");
    const names = ids.length ? (await db.select({ name: schema.products.name }).from(schema.products).where(inArray(schema.products.id, ids))).map((p) => p.name) : [];
    const tips = (await import("@/lib/package-options")).packageReminders((await getSettings()) as unknown as Record<string, unknown>, names);
    if (tips.length) message += ` Reminder: ${tips.join(" ")}`;
  }
  return { ok: true, message, orderId: r.orderId, ...(cardUrl ? { cardUrl, cardCents } : {}) };
}

export type DirectoryHit = { id: number; lastName: string; firstName: string; house: string; street: string; unit: string | null; town: string; zip: string; phone: string | null; address: string; shared: boolean };

/**
 * New booking: Directory entries matching a phone number, a name or a street (Abraham, Nov 24, 2026). The Directory
 * list is Owner only (Nov 22-23, 2026), so the Secretary gets no suggestions here.
 */
export async function directorySuggestAction(q: string): Promise<DirectoryHit[]> {
  const me = await requireAdmin();
  if (me.role !== "owner") return [];
  const text = q.trim();
  if (text.length < 2) return [];
  const { sql, and, or, ilike } = await import("drizzle-orm");
  const { likeEscape } = await import("@/lib/filter-params");
  const d = schema.directoryEntries;
  const { phoneQueryDigits } = await import("@/lib/phone-search");
  const pd = phoneQueryDigits(text); // however it is typed (Nov 24, 2026); start, local start or last 4 (Nov 25, 2026)
  const digits = pd ?? "";
  const { phoneMatchSql } = await import("@/lib/phone-search-sql");
  const words = text.replace(/[^\p{L}\p{N}\s'-]/gu, " ").split(/\s+/).filter((w) => /\p{L}/u.test(w)); // a phone number typed with dashes is not a name
  // B5 (Hark for Abraham, Dec 1, 2026): an address typed ("48 Satmar Dr", "48 Satmar Drive unit 302") is matched by its
  // parts: the house exactly, the street words (short or long form), the unit exactly, the town / zip when typed
  const { parseAddressQuery, streetWordForms, unitOrder, directoryMatchScore, directorySuggestMax, directoryFuzzyOn } = await import("@/lib/directory-address-query");
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const cap = directorySuggestMax(st);
  const aq = pd ? null : parseAddressQuery(text);
  let rows: (typeof d.$inferSelect)[];
  if (aq) {
    const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const wordCond = (w: string) => sql`${d.street} ~* ${`\\m(${streetWordForms(w).map(esc).join("|")})\\M`}`;
    const place = [...(aq.zip ? [sql`${d.zip} = ${aq.zip}`] : []), ...(aq.town ? [ilike(d.town, `%${likeEscape(aq.town)}%`)] : [])];
    const houseIs = sql`upper(trim(${d.house})) = ${aq.house}`;
    // exact: this house on this street (every word), in the town / zip typed
    rows = await db.select().from(d).where(and(houseIs, ...aq.streetWords.map(wordCond), ...place)).limit(200);
    // close ones only when nothing matches exactly: the same house number, any typed street word (never another house)
    if (!rows.length) rows = await db.select().from(d).where(and(houseIs, or(...aq.streetWords.map(wordCond))!)).limit(200);
    // Amsterdam fix part 2 (Abraham, Dec 2, 2026, 6:39 PM ET): best match first: the unit typed, then the ZIP, then the
    // town, then the whole street name typed; the cap is the Owner's (directorySuggestMax, 12 to start)
    rows.sort((a, b) => directoryMatchScore(b, aq) - directoryMatchScore(a, aq) || unitOrder(a.unit, b.unit) || a.lastName.localeCompare(b.lastName) || a.id - b.id);
    rows = rows.slice(0, cap);
  } else {
    const conds = [];
    if (digits.length >= 3) conds.push(or(phoneMatchSql(d.phone, digits), ilike(d.house, `${likeEscape(digits)}%`))!);
    for (const w of words) { const e = likeEscape(w); conds.push(or(ilike(d.lastName, `${e}%`), ilike(d.firstName, `${e}%`), ilike(d.street, `%${e}%`), ilike(d.yiddishLastName, `${e}%`), ilike(d.yiddishFirstName, `${e}%`))!); } // Admin bug 1
    if (!conds.length) return [];
    rows = await db.select().from(d).where(and(...conds)).orderBy(d.lastName, d.firstName, d.id).limit(cap);
    // decided item A20: fuzzy mode (Off): only when nothing matched, names one or two letters off, closest first
    if (!rows.length && words.length && !digits && directoryFuzzyOn(st)) {
      const { fuzzyNameScore } = await import("@/lib/directory-address-query");
      const firstLetters = [...new Set(words.map((w) => w[0]))];
      const pool = await db.select().from(d).where(or(...firstLetters.flatMap((l) => [ilike(d.lastName, `${likeEscape(l)}%`), ilike(d.firstName, `${likeEscape(l)}%`)]))!).limit(5000);
      const scored = pool
        .map((r) => {
          const per = words.map((w) => Math.min(...[r.lastName, r.firstName].map((n) => fuzzyNameScore(w, n) ?? 99)));
          return { r, score: per.every((x) => x < 99) ? per.reduce((t, x) => t + x, 0) : null };
        })
        .filter((x): x is { r: (typeof d.$inferSelect); score: number } => x.score !== null);
      scored.sort((a, b) => a.score - b.score || a.r.lastName.localeCompare(b.r.lastName) || a.r.id - b.r.id);
      rows = scored.slice(0, cap).map((x) => x.r);
    }
  }
  const phones = [...new Set(rows.map((r) => r.phone).filter(Boolean))] as string[];
  const counts = new Map<string, number>();
  if (phones.length) {
    const c = await db.execute(sql`SELECT phone, COUNT(*)::int AS n FROM directory_entries WHERE phone IN (${sql.join(phones.map((p) => sql`${p}`), sql`, `)}) GROUP BY phone`);
    for (const x of c.rows as { phone: string; n: number }[]) counts.set(x.phone, Number(x.n));
  }
  const { findStreet } = await import("@/lib/streets");
  return rows.map((r) => {
    const street = findStreet(r.street)?.spoken ?? r.street;
    return {
      id: r.id,
      lastName: r.lastName,
      firstName: r.firstName,
      house: r.house,
      street: r.street,
      unit: r.unit,
      town: r.town,
      zip: r.zip,
      phone: r.phone,
      address: `${r.house} ${street}${r.unit ? `, unit ${r.unit}` : ""}, ${r.town}, NY ${r.zip}`,
      shared: (r.phone ? counts.get(r.phone) ?? 1 : 1) > 1,
    };
  });
}

/** The customer's saved home address for this phone number (the billing box "... the home address"). Owner and Secretary. */
export async function savedAddressAction(phoneRaw: string): Promise<string | null> {
  await requireAdmin();
  const phone = phoneRaw ? toE164(phoneRaw) : null;
  if (!phone) return null;
  const [c] = await db.select({ address: schema.customers.address }).from(schema.customers).where(eq(schema.customers.phone, phone)).limit(1);
  return c?.address?.trim() || null;
}
