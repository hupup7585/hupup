"use server";
import { prefillFor } from "@/lib/pay-prefill";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { config } from "@/lib/config";
import { getPaymentGroup, orderNumber, payingDays } from "@/lib/orders";
import { ensureGroupPriced } from "@/lib/order-pricing";
import { PAYMENT_UNAVAILABLE, onlinePaymentReady, paymentLink } from "@/lib/sola";
import { splitBillingAddress } from "@/lib/billing-address";
import { recordTermsAcceptance, verifyPayToken } from "@/lib/rental-terms";
import { PAY_AGREE_LABEL } from "./label";
import { recordBookingConsents } from "@/lib/booking-consent";
import { LINK_TEXT, chooseLinkOption, linkOptionsActive, holdAgain, linkExpired, holdForCardPage, linkRulesActive } from "@/lib/late-payment";


/** Ideas #3 and #8 (Dec 4, 2026, both Off): the amount for this card (several cards) and the tip picked; checked on the server. */
export type PayExtras = { splitCents?: number | null; tipIndex?: number | null; tipCents?: number | null };

/** Customer checked the (unchecked-by-default) box: record the acceptance, then continue to Sola. */
export async function agreeAndPayAction(orderId: number, token: string, agreed: boolean, sms: { transactional: boolean; marketing: boolean } = { transactional: false, marketing: false }, billingSame?: boolean, saveCard = false, extras: PayExtras = {}): Promise<{ error: string } | void> {
  {
    const { payLinkClosed, holdRefusedLinkForShabbes } = await import("@/lib/payments-closed");
    const closed = await payLinkClosed(); // PA-01: the Admin lead minutes before the cut-off (0 = today)
    if (closed) {
      // Abraham, Nov 29, 2026: a link refused for Shabbes opens again at Shabbes end for one hour (its items held)
      if (closed.until && verifyPayToken(orderId, token)) {
        const g = await getPaymentGroup(orderId);
        if (g) await holdRefusedLinkForShabbes(g.orders.map((d) => d.order.id), closed.until, new Date(), "payPage");
      }
      return { error: closed.lines.join(" ") };
    }
  }
  if (!verifyPayToken(orderId, token)) return { error: "This payment link is not valid. Please call us." };
  // Decision 53: while the Terms are a draft on the live site there is no Terms box, so none is required or recorded
  const askTerms = await (await import("@/lib/terms-scope")).termsOnFor("pay"); // WB-49
  if (askTerms && !agreed) return { error: "Please check the box to agree to the Terms and Conditions before paying." };
  // Nov 24, 2026: no online payment without the Sola page name (never the test link on the live site)
  if (!onlinePaymentReady()) return { error: PAYMENT_UNAVAILABLE };
  // One charge for every rental day booked together (payment group)
  let pre = await getPaymentGroup(orderId);
  if (!pre) return { error: "Order not found." };
  // Decision D16: the hour after Shabbes for a link refused for Shabbes (a Friday booking whose hold had ended), while free
  {
    const { reopenRefusedShabbesLink } = await import("@/lib/payments-closed");
    if ((await reopenRefusedShabbesLink(pre.orders.map((d) => d.order.id))).length) pre = (await getPaymentGroup(orderId)) ?? pre;
  }
  // Card payment not confirmed (Abraham y, Nov 29, 2026): a phone card try of this order that could not be confirmed is
  // looked up in Sola again first; a charge found counts, so the link takes nothing more (nobody pays twice)
  {
    const { recheckUnconfirmedPhoneTries } = await import("@/lib/sola-phonepay");
    if (!pre.paid && (await recheckUnconfirmedPhoneTries(pre.orders.map((d) => d.order.id)))) pre = (await getPaymentGroup(orderId)) ?? pre;
  }
  // Deep check Nov 30 15:00 C1: and an approved Sola sale on this order whose notice never arrived (nobody pays twice)
  {
    const { recheckSolaBeforePay } = await import("@/lib/sola-confirm");
    if (!pre.paid && (await recheckSolaBeforePay(pre.orders, orderId))) pre = (await getPaymentGroup(orderId)) ?? pre;
  }
  if (!(await ensureGroupPriced(pre.orders.filter((d) => d.order.status === "PENDING_PAYMENT").map((d) => d.order.id)))) return { error: "This order is not ready for payment yet. Please call us." };
  let group = await getPaymentGroup(orderId); // priced: items + delivery + tax
  if (!group) return { error: "Order not found." };
  // The link rule (preview until Abraham approves the wording): an ended hold can't be paid
  // Deep check Nov 27 #3: a day staff cancelled does not make the link expired, and does not stop paying for the others
  if (linkRulesActive() && (await linkExpired(group.orders))) {
    await (await import("@/lib/customer-words")).loadWords(); // the Owner's words (Settings > Wording)
    return { error: LINK_TEXT.expiredTitle + "." };
  }
  if (!group.orders.some((d) => d.order.status === "PENDING_PAYMENT")) {
    // B-20 gap (Dec 3, 2026): Admin "depositBalanceByLink" (Off = today: this refusal). On, with deposits active: the
    // balance after a deposit, worked out here on the server, goes to Sola's card page; no hold (the items are booked)
    const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
    const bal = await (await import("@/lib/deposit-balance-link")).linkBalance(group.orders, st);
    if (bal) return payBalance(group, bal, orderId, askTerms, sms, billingSame, saveCard);
  }
  if (!group.orders.some((d) => d.order.status === "PENDING_PAYMENT")) return { error: "This order is not waiting for payment. Please call us." };
  const linkSt = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const X = await import("@/lib/pay-extras");
  // Ideas #8 (Dec 4, 2026, payTipOn, Off): the tip the customer chose becomes the order's tip line (no tax) before the
  // amount is worked out, so the card page asks for the total with the tip. Checked here; never taken as an amount alone.
  // A customer who comes back before paying chooses again (no tip removes the box's own unpaid tip line).
  {
    const offer = await X.tipOffer(linkSt, group.primary.order.id);
    if (offer) {
      const tip = X.chosenTipCents(linkSt, await X.tipBase(linkSt, group.primary.order), { index: extras.tipIndex, cents: extras.tipCents });
      if (tip && "error" in tip) return { error: tip.error };
      if (await X.setCheckoutTip(linkSt, group.primary.order.id, tip ? tip.cents : 0)) {
        await ensureGroupPriced(group.orders.filter((d) => d.order.status === "PENDING_PAYMENT").map((d) => d.order.id));
        group = (await getPaymentGroup(orderId)) ?? group;
      }
    }
  }
  const full = group.primary;
  const fullDue = group.due;
  if (fullDue <= 0) return { error: "Nothing left to pay." };
  // Books request B-20 (Dec 3, 2026): with deposits active (depositOn "yes" and approved words) the link charges the
  // deposit still missing; otherwise the amount due, as today. Worked out here on the server, never taken from the page.
  // Question (c), built Off: with "Payment Link Takes the Next Part" on, a one-day order with a plan pays its next part
  const part = group.orders.length === 1 ? await (await import("@/lib/payment-plan")).planLinkPart(linkSt, group.orders[0].order) : null;
  let due = part ? Math.min(fullDue, part.cents) : (await import("@/lib/deposit-rules")).linkChargeCents(group.orders, fullDue, linkSt);
  // Ideas #3 (Dec 4, 2026, payLinkSplitOn, Off): the amount for this card, when the customer pays with several cards.
  // Only a one-day order whose link takes the whole amount due (no deposit or plan part); checked here on the server.
  if (extras.splitCents != null && extras.splitCents !== due) {
    const paidNow = group.orders[0].order.paidCents;
    const offer = await X.splitOffer(linkSt, group.orders.map((d) => d.order.id), due, due === fullDue, paidNow);
    if (offer) {
      const why = X.checkSplitAmount(linkSt, due, extras.splitCents, await X.splitPartsSoFar(group.orders[0].order.id, paidNow));
      if (why) return { error: why };
      await X.startSplitPart(group.orders[0].order.id, extras.splitCents, due, paidNow);
      due = extras.splitCents;
    }
  }
  const h = await headers();
  // One record per rental day paid together (Abraham: every reservation), each with date, time, IP and version
  const pendingDays = group.orders.filter((x) => x.order.status === "PENDING_PAYMENT");
  const shown = askTerms ? await (await import("@/lib/terms-scope")).termsToRecord() : null; // WB-49: the text shown
  for (const day of askTerms ? pendingDays : []) {
    await recordTermsAcceptance({
      orderId: day.order.id,
      customerId: full.customer?.id ?? null,
      phone: full.customer?.phone ?? null,
      termsVersion: shown!.version,
      termsText: shown!.text,
      method: "web_checkbox",
      acceptanceStatement: `Checked "${PAY_AGREE_LABEL}" (unchecked by default) and continued to payment`,
      amountCents: day.order.id === pendingDays[0].order.id ? due : null, // the amount once, on the first day paid
      ip: (h.get("x-forwarded-for") || "").split(",")[0].trim() || null,
      userAgent: h.get("user-agent")?.slice(0, 500) ?? null,
      pageUrl: `${config.siteUrl()}/pay/${orderNumber(orderId)}`, // the address the customer opened
    });
  }
  // The two optional text-consent boxes (never required to pay); saved like every other consent
  // Q23: the box to save the card (shown only once Abraham approves its words and the Owner turns the option on)
  if (saveCard) {
    const sc = await import("@/lib/saved-card");
    if (await sc.savedCardOffered()) await sc.recordSavedCardAgreement(pendingDays.map((d) => d.order.id), sc.SAVED_CARD_AGREE_PROPOSED, (h.get("x-forwarded-for") || "").split(",")[0].trim() || null, h.get("user-agent")?.slice(0, 500) ?? null);
  }
  await recordBookingConsents({
    phone: full.customer?.phone,
    transactional: sms.transactional === true,
    marketing: sms.marketing === true,
    source: "web",
    orderId,
    ip: (h.get("x-forwarded-for") || "").split(",")[0].trim() || null,
    userAgent: h.get("user-agent")?.slice(0, 500) ?? null,
    pageUrl: `${config.siteUrl()}/pay/${orderNumber(orderId)}`, // the address the customer opened
  });
  // 10 minutes to finish on the secure card page (Sola can't tell us about typing there)
  if (linkRulesActive()) await holdForCardPage(group.orders.map((d) => d.order.id));
  // Abraham, Nov 29, 2026, 8:44 PM: one box, "Billing address is the same as the delivery address". Checked: the
  // delivery address goes to Sola as the billing street, city, state and ZIP. Unchecked: no billing address is sent,
  // so Sola's own card page asks for it (decision 52, option b, until Abraham gives words for typed fields here).
  const days = payingDays(group.orders, full);
  const deliveryAddress = full.order.deliveryAddress ?? days.find((d) => d.order.deliveryAddress)?.order.deliveryAddress ?? null;
  const billing = billingSame === undefined ? undefined : billingSame && deliveryAddress ? splitBillingAddress(deliveryAddress) : {};
  const link = paymentLink({ orderId: full.order.id, amountCents: due, prefill: prefillFor(full, days, `#${orderNumber(full.order.id)}`), prefillSkip: (await (await import("@/lib/settings")).getSettings()).payLinkPrefillSkip /* Y32: blank = everything, as today */, ...(billing ? { billing } : {}) });
  if (!link) return { error: PAYMENT_UNAVAILABLE };
  // Q22 (Abraham, Dec 1, 2026, 11:38 PM ET): Stripe backup when Sola fails (down, no answer in time, server error)
  const backup = await stripeBackupLink(full.order.id, due, token, full.customer?.email ?? null);
  redirect(backup ?? link);
}

type Group = NonNullable<Awaited<ReturnType<typeof getPaymentGroup>>>;

/**
 * B-20 gap: the balance after a deposit on a booking whose days are all confirmed. The same records as a first payment
 * (Terms acceptance when asked, the saved-card box, text consents), then Sola's card page for exactly the balance. The
 * preview guard is read fresh; the Stripe backup is not used here (it sees nothing due and would send the customer back).
 */
async function payBalance(group: Group, bal: { cents: number; orderIds: number[] }, orderId: number, askTerms: boolean, sms: { transactional: boolean; marketing: boolean }, billingSame: boolean | undefined, saveCard: boolean): Promise<{ error: string } | void> {
  if (await (await import("@/lib/preview-money")).previewBlocksMoney()) return { error: PAYMENT_UNAVAILABLE };
  const full = group.primary;
  const h = await headers();
  const ip = (h.get("x-forwarded-for") || "").split(",")[0].trim() || null;
  const ua = h.get("user-agent")?.slice(0, 500) ?? null;
  const pageUrl = `${config.siteUrl()}/pay/${orderNumber(orderId)}`;
  const balDays = group.orders.filter((d) => bal.orderIds.includes(d.order.id));
  const shown = askTerms ? await (await import("@/lib/terms-scope")).termsToRecord() : null;
  for (const day of askTerms ? balDays : []) {
    await recordTermsAcceptance({ orderId: day.order.id, customerId: full.customer?.id ?? null, phone: full.customer?.phone ?? null, termsVersion: shown!.version, termsText: shown!.text, method: "web_checkbox", acceptanceStatement: `Checked "${PAY_AGREE_LABEL}" (unchecked by default) and continued to payment`, amountCents: day.order.id === balDays[0].order.id ? bal.cents : null, ip, userAgent: ua, pageUrl });
  }
  if (saveCard) {
    const sc = await import("@/lib/saved-card");
    if (await sc.savedCardOffered()) await sc.recordSavedCardAgreement(bal.orderIds, sc.SAVED_CARD_AGREE_PROPOSED, ip, ua);
  }
  await recordBookingConsents({ phone: full.customer?.phone, transactional: sms.transactional === true, marketing: sms.marketing === true, source: "web", orderId, ip, userAgent: ua, pageUrl });
  const days = payingDays(group.orders, full);
  const deliveryAddress = full.order.deliveryAddress ?? days.find((d) => d.order.deliveryAddress)?.order.deliveryAddress ?? null;
  const billing = billingSame === undefined ? undefined : billingSame && deliveryAddress ? splitBillingAddress(deliveryAddress) : {};
  const link = paymentLink({ orderId: full.order.id, amountCents: bal.cents, prefill: prefillFor(full, days, `#${orderNumber(full.order.id)}`), prefillSkip: (await (await import("@/lib/settings")).getSettings()).payLinkPrefillSkip, ...(billing ? { billing } : {}) });
  if (!link) return { error: PAYMENT_UNAVAILABLE };
  await (await import("@/lib/deposit-balance-link")).recordBalanceLinkStart(full.order.id, bal.cents, bal.orderIds);
  redirect(link);
}

/**
 * Q22: Stripe backup On and Sola's card page failing: Stripe's checkout page for this order (after Sola is checked for
 * the order, so nobody pays twice). Backup Off: Sola as always; a failing Sola is noticed after the answer and the Owner
 * is emailed. Null = Sola's page.
 */
async function stripeBackupLink(orderId: number, due: number, token: string, email: string | null): Promise<string | null> {
  const sb = await import("@/lib/stripe-backup");
  const b = await sb.getBackup();
  if (!(b.on && sb.backupReadyFrom(b).ready)) {
    // Off: never slows the customer down; Sola is looked at after the answer, only to tell the Owner
    try {
      const { after } = await import("next/server");
      after(async () => {
        const f = await sb.checkSolaPage(b.timeoutSec);
        if (f) await sb.solaFailed("website", f, { orderId, backupUsed: false });
      });
    } catch {
      /* outside a request (tests): nothing to check */
    }
    return null;
  }
  const failure = await sb.checkSolaPage(b.timeoutSec);
  if (!failure || !sb.switchesFor(b, failure)) {
    if (failure) await sb.solaFailed("website", failure, { orderId, backupUsed: false });
    return null;
  }
  // paid or being paid in Sola: never a second charge (the pay page then shows the order as it is now)
  if (await sb.solaPaidOrPending(orderId)) return `/pay/${orderNumber(orderId)}?t=${encodeURIComponent(token)}`;
  try {
    const url = await sb.createBackupCheckout({ orderId, amountCents: due, email, token });
    await sb.solaFailed("website", failure, { orderId, backupUsed: true });
    return url;
  } catch (e) {
    console.error("[stripe backup] checkout", (e as Error).message);
    await sb.solaFailed("website", failure, { orderId, backupUsed: false });
    return null;
  }
}

/** Expired link: "Check availability again". Free items are held again; taken ones get their nearest options. */
/** Deep check Nov 27 #11: on Shabbes and Yom Tov nothing is held or re-booked from the link (the page shows the closed line). */
async function paymentsClosedNow() {
  const { paymentsClosedLine } = await import("@/lib/payments-closed");
  return Boolean(await paymentsClosedLine());
}

export async function checkAgainAction(orderId: number, token: string) {
  if (!linkRulesActive() || !verifyPayToken(orderId, token) || (await paymentsClosedNow())) redirect(`/pay/${orderNumber(orderId)}?t=${encodeURIComponent(token)}`);
  const group = await getPaymentGroup(orderId);
  if (group) await holdAgain(group.orders.map((d) => d.order.id), orderId);
  redirect(`/pay/${orderNumber(orderId)}?t=${encodeURIComponent(token)}&held=1`);
}

/** A taken item: the customer tapped one of its nearest options (checked again on the server). */
export async function chooseOptionAction(orderId: number, token: string, index: number, productId: number, date: string) {
  if (!linkOptionsActive() || !verifyPayToken(orderId, token) || (await paymentsClosedNow())) redirect(`/pay/${orderNumber(orderId)}?t=${encodeURIComponent(token)}`);
  await chooseLinkOption(orderId, index, productId, date);
  redirect(`/pay/${orderNumber(orderId)}?t=${encodeURIComponent(token)}&held=1`);
}

/** The "add more time" button (Abraham, Nov 30, 2026, 10:34 PM ET): 3 more minutes, at most 2 times per link. */
export async function addTimeAction(orderId: number, token: string): Promise<{ ok: boolean; until?: string; usesLeft?: number }> {
  if (!verifyPayToken(orderId, token) || (await paymentsClosedNow())) return { ok: false };
  const { addMinutesToHold, payTimer } = await import("@/lib/late-payment");
  if (!(await payTimer()).buttonOn) return { ok: false };
  const group = await getPaymentGroup(orderId);
  if (!group || group.paid) return { ok: false };
  const ids = [orderId, ...group.orders.map((d) => d.order.id).filter((x) => x !== orderId)];
  const r = await addMinutesToHold(ids);
  return r.ok ? { ok: true, until: r.until!.toISOString(), usesLeft: r.usesLeft } : { ok: false };
}

/**
 * Setup on the pay page (Abraham, Dec 1, 2026, 1:45 PM ET): the customer ticks or unticks the Owner's Setup service. The
 * line goes on (or comes off) the first day still waiting for payment and the page is shown again from the server, so
 * Setup is its own line, the sales tax and Total due are worked out the usual way, and the pay button charges that total.
 */
export async function setSetupAction(orderId: number, token: string, wanted: boolean): Promise<{ ok: boolean }> {
  if (!verifyPayToken(orderId, token) || (await paymentsClosedNow())) return { ok: false };
  const group = await getPaymentGroup(orderId);
  if (!group || group.paid) return { ok: false };
  const first = group.orders.find((d) => d.order.status === "PENDING_PAYMENT");
  if (!first) return { ok: false };
  // an ended hold can't be paid (as the pay button): the order is not changed either
  if (linkRulesActive() && (await linkExpired(group.orders))) return { ok: false };
  const { applySetupChoice, setupService, setupTargets } = await import("@/lib/setup-addon");
  if (wanted && !(await setupService())) return { ok: false }; // no Setup service with a price in Admin: not offered
  if (wanted && !(await (await import("@/lib/money-alternatives")).setupOfferedOn("website"))) return { ok: false }; // Y47: Setup off on the website
  // Pricing audit PA-22: the Owner's days rule ("firstUnpaidDay" = today: one line on the first day waiting for payment)
  const waiting = group.orders.filter((d) => d.order.status === "PENDING_PAYMENT").map((d) => d.order.id);
  const targets = await setupTargets(waiting);
  if (targets.length === 1 && targets[0].orderId === first.order.id && !targets[0].countIds.length) {
    await applySetupChoice(first.order.id, wanted);
    return { ok: true };
  }
  const on = new Set(wanted ? targets.map((t) => t.orderId) : []);
  for (const id of waiting) if (!on.has(id)) await applySetupChoice(id, false);
  if (wanted) for (const t of targets) await applySetupChoice(t.orderId, true, "pay_page", t.countIds);
  return { ok: true };
}

/**
 * Payments A97 (giftCardPayPageOn with giftCardsOn, and the box words approved; Off = no box, as today): the customer
 * types a gift card code to pay part or all of the balance. The card's balance is taken in one locked step and the
 * amount is recorded on the order as a payment ("other", gift card), never a card charge; a refused payment puts the
 * balance back. At most 5 refused tries an hour per order.
 */
export async function payGiftCardAction(orderId: number, token: string, code: string, amount: string): Promise<{ ok: boolean; message: string }> {
  const { getSettings } = await import("@/lib/settings");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const { giftCardBoxWords, giftCardBoxLines } = await import("@/lib/payments-parked");
  // every line the customer reads is the Owner's approved wording (Admin, Payments > More Payment Tools)
  const lines = giftCardBoxLines(st);
  const NO = lines.no;
  if (!giftCardBoxWords(st) || !verifyPayToken(orderId, token) || (await paymentsClosedNow())) return { ok: false, message: NO };
  const { db, schema } = await import("@/lib/db");
  const { sql } = await import("drizzle-orm");
  const wrong = (await db.execute(sql`SELECT count(*)::int AS n FROM audit_log WHERE action = 'pay.gift_card_refused' AND entity_id = ${String(orderId)} AND created_at > now() - interval '1 hour'`)).rows[0] as { n: number };
  if (Number(wrong.n) >= 5) return { ok: false, message: NO };
  const group = await getPaymentGroup(orderId);
  const day = group?.orders.find((d) => d.order.id === orderId)?.order;
  const { balanceDueCents } = await import("@/lib/balance-due");
  const due = day && day.status === "PENDING_PAYMENT" ? Math.max(0, balanceDueCents(day)) : 0;
  const { parseMoneyToCents } = await import("@/lib/money");
  const cents = String(amount ?? "").trim() === "" ? due : (parseMoneyToCents(String(amount)) ?? 0);
  const refuse = async (why: string) => {
    await db.insert(schema.auditLog).values({ action: "pay.gift_card_refused", entityType: "order", entityId: String(orderId), after: { why } });
    return { ok: false, message: NO };
  };
  if (!day || due <= 0) return refuse("nothing due");
  if (!(cents > 0) || cents > due) return { ok: false, message: NO };
  const G = await import("@/lib/gift-cards");
  const by = { userId: null, name: "Customer (payment page)" };
  const take = await G.takeFromGiftCard(String(code ?? ""), orderId, cents, by);
  if (!take.ok) return refuse(take.message);
  const { markPaid } = await import("@/lib/orders");
  const r = await markPaid(orderId, cents, "other", `gift-card-${take.useId}`).catch(() => null);
  if (!r) {
    await G.putBackGiftCardUse(take.useId, "the payment was not recorded", by);
    return { ok: false, message: NO };
  }
  await db.insert(schema.auditLog).values({ action: "order.payment_recorded", entityType: "order", entityId: String(orderId), after: { cents, method: "other", methodName: `Gift card ${take.code}`, by: "customer" } });
  return { ok: true, message: lines.done.replace(/\{amount\}/g, `$${(cents / 100).toFixed(2)}`) };
}
