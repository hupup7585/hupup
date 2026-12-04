import { firstParams } from "@/lib/filter-params";
import { after } from "next/server";
import { runWhileAwake } from "@/lib/cron-schedule";
import { prefillFor } from "@/lib/pay-prefill";
import { PAY_HEADING, closedNoticeParts, holdRefusedLinkForShabbes, payLinkClosed } from "@/lib/payments-closed";
import { writtenShabbos } from "@/lib/written-shabbos";
import { notFound, redirect } from "next/navigation";
import { PAYMENT_UNAVAILABLE, onlinePaymentReady, paymentLink } from "@/lib/sola";
import { getPaymentGroup, orderNumber, payingDays } from "@/lib/orders";
import { ensureGroupPriced } from "@/lib/order-pricing";
import { verifyPayToken } from "@/lib/rental-terms";
import PayForm from "./PayForm";
import SetupChoice from "./SetupChoice";
import AddTimeButton from "./AddTimeButton";
import { linkHoldMinutes } from "@/lib/settings";
import { websiteSettings as getSettings } from "@/lib/setting-options"; // deep check addendum: Website channel rules
import { webConsentCopy } from "@/lib/sms-terms-v2";
import { smsNumberDisplay } from "@/lib/sms-number";
import DualDate from "@/components/DualDate";
import { LINK_TEXT, linkHoldKindOf, linkExpired, holdForCardPage, keepHoldWhileActive, linkOptionsActive, linkRulesActive, removedWithOptions } from "@/lib/late-payment";
import { checkAgainAction, chooseOptionAction } from "./actions";
import { orderIdFromParam } from "@/lib/order-path";
import { BREAKDOWN_LABELS, DELIVERY_SENTENCE, payBreakdown, pickupSentenceFor } from "@/lib/pay-breakdown";
import { titleCase } from "@/lib/title-case";
import LinkSeen from "./LinkSeen";
import { headers } from "next/headers";

export const dynamic = "force-dynamic";
export async function generateMetadata() {
  return (await import("@/lib/page-meta")).pageMeta("pay"); // WB-44: an Admin description once approved (empty = none)
} // deep check 08:58 D25 (S42): no description inherited from the home page (noindex); Title Case (Abraham, Nov 29, 2026)

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

/** Hark's review L5: the minutes this order's own hold really has left (not today's setting), at least 1. */
function minutesLeft(until: Date, now = Date.now()) {
  return Math.max(1, Math.ceil((until.getTime() - now) / 60000));
}

/** Review-and-pay page (from the payment text). Terms must be accepted with an unchecked box before Sola. */
/** The "add more time" button's details, or null when it is off or has no uses left (Abraham, Nov 30, 2026, 10:34 PM ET). */
async function addTimeProps(primaryId: number, ids: number[]) {
  await (await import("@/lib/customer-words")).loadWords();
  const { addMinutesOffer, payTimer, ADD_TIME_WORDS, addTimeLastWarning } = await import("@/lib/late-payment");
  const t = await payTimer();
  if (!t.buttonOn) return null;
  const offer = await addMinutesOffer([primaryId, ...ids.filter((x) => x !== primaryId)]);
  if (!offer.until || offer.usesLeft <= 0) return null;
  return { until: offer.until.toISOString(), serverNow: new Date().toISOString(), warnMs: t.warn * 60_000, usesLeft: offer.usesLeft, lastWarning: addTimeLastWarning(1, t.add), label: (await import("@/lib/title-case")).titleCase(ADD_TIME_WORDS(t.add)) }; // deep check Nov 30 11:58 B20: a button, in Title Case (capitals only)
}

export default async function PayPage({ params, searchParams }: { params: Promise<{ orderId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // The payment page reads the database anyway: the time-sensitive jobs get a chance to run, after the page
  after(() => runWhileAwake().catch((e) => console.error("[run while awake]", e)));
  const { orderId } = await params;
  const { t, held } = firstParams(await searchParams); // T23: a value given twice
  const id = orderIdFromParam(orderId); // the order number (1077) or an older id link (77)
  if (!Number.isInteger(id) || !verifyPayToken(id, t)) notFound();
  // Deep check W-02 (Dec 2, 2026): Admin "payLinkRealOpenOnly" (Off = today). On: a texting app's preview robot gets a
  // bare page and changes nothing, and opening the page changes nothing until the customer really has it on screen
  const { realOpenOnly, previewBot } = await import("@/lib/pay-link-open");
  const defer = await realOpenOnly();
  if (defer && (await previewBot((await headers()).get("user-agent"))))
    return (
      <main className="min-h-screen bg-hu-tint px-4 py-10 font-display text-hu-deep" data-preview-bot>
        <h1 className="text-center text-2xl font-extrabold">{titleCase(PAY_HEADING)}</h1>
      </main>
    );
  const seen = (mode: "page" | "card", go?: string) => (defer ? <LinkSeen orderId={id} token={t!} mode={mode} go={go} /> : null);
  // Every link charges items + delivery + tax: price any order not priced yet (made in Admin, or older ones)
  await (await import("@/lib/customer-words")).loadWords(); // the Owner's words (Settings > Wording) on this page at once
  let before = await getPaymentGroup(id);
  if (!before) notFound();
  // B-20 gap (Dec 3, 2026): Admin "depositBalanceByLink" (Off = today: null). On, with deposits active: the balance after
  // a deposit on a booking whose days are all confirmed, worked out here on the server; it gets the same guards as today
  const BL = await import("@/lib/deposit-balance-link");
  const balanceOf = async (g: NonNullable<typeof before>) => (g.due > 0 ? null : await BL.linkBalance(g.orders, (await getSettings()) as unknown as Record<string, unknown>));
  const balBefore = await balanceOf(before);
  // Abraham, Nov 27, 2026: payment links do not work from the phone cut-off (15 minutes before candle lighting) until
  // the phone reopens after Shabbes / Yom Tov: a closed notice, no card form
  // Deep check 06:00 M39: an expired link (every day released, so nothing shows as due) is closed too, so it never
  // shows a "Check availability again" button that does nothing until Shabbes / Yom Tov is over
  const closed = before.due > 0 || balBefore || (linkRulesActive() && (await linkExpired(before.orders))) ? await payLinkClosed() : null;
  if (closed) {
    // Abraham, Nov 29, 2026: a link refused for Shabbes opens again at Shabbes end for exactly one hour (its items held)
    if (!defer && closed.until) await holdRefusedLinkForShabbes(before.orders.map((d) => d.order.id), closed.until, new Date(), "payPage");
    if (!defer) await (await import("@/lib/payments-closed")).holdSentLinksOverShabbes(); // Q18: every link sent before the cut-off
  return (
      <main className="min-h-screen bg-hu-tint px-4 py-10 font-display text-hu-deep">
        <div className="mx-auto max-w-md rounded-2xl border-2 border-hu-deep bg-white p-6 text-center" data-payments-closed>
          <h1 className="text-2xl font-extrabold">{titleCase(PAY_HEADING)}</h1>
          {closedNoticeParts(closed).lines.map((l, i) => (
            <p key={i} className={i === 0 ? "mt-4" : "mt-3 font-bold"} data-closed-line>{l}</p>
          ))}
          {/* Abraham, Nov 30, 2026, 12:39 AM ET: the blessing as a heading under the closed message */}
          <p className="mt-6 text-center text-2xl font-extrabold leading-snug" data-closed-blessing>{closedNoticeParts(closed).blessing}</p>
          {seen("page")}
        </div>
      </main>
    );
  }
  // Decision D16 (Abraham, Nov 29, 2026, 3:03 PM): in the hour after Shabbes, a link refused for Shabbes whose hold had
  // ended (a Friday booking) is brought back while its items are still free; else the expired page below, as before
  if (!defer) {
    const { reopenRefusedShabbesLink, holdSentLinksOverShabbes } = await import("@/lib/payments-closed");
    await holdSentLinksOverShabbes(); // Q18: a link sent before the cut-off and never opened over Shabbos
    if ((await reopenRefusedShabbesLink(before.orders.map((d) => d.order.id))).length) before = (await getPaymentGroup(id)) ?? before;
  }
  // Nov 24, 2026: no online payment without the Sola page name; never a link that skips the card step
  // (B-20 gap: a balance also respects the preview guard, read fresh)
  if ((before.due > 0 && !onlinePaymentReady()) || (balBefore && (!onlinePaymentReady() || (await (await import("@/lib/preview-money")).previewBlocksMoney()))))
    return (
      <main className="min-h-screen bg-hu-tint px-4 py-10 font-display text-hu-deep">
        <div className="mx-auto max-w-md rounded-2xl border-2 border-hu-deep bg-white p-6 text-center" data-payment-unavailable>
          <h1 className="text-2xl font-extrabold">{titleCase(PAY_HEADING)}</h1>
          <h2 className="mt-3 text-xl font-bold">{PAYMENT_UNAVAILABLE}</h2>
        </div>
      </main>
    );
  // Deep check Nov 29 03:00 T1: a phone card try of this order that could not be confirmed is looked up in Sola again
  // before anything else, here too (the live site goes straight on to Sola while the Terms are a draft, so the pay
  // button's check never ran): a charge found counts, and the customer is never sent to pay a second time
  if (before.due > 0 && !before.paid) {
    const { recheckUnconfirmedPhoneTries } = await import("@/lib/sola-phonepay");
    if (await recheckUnconfirmedPhoneTries(before.orders.map((d) => d.order.id))) before = (await getPaymentGroup(id)) ?? before;
  }
  // Deep check Nov 30 15:00 C1: a Sola sale on this order whose notice never arrived counts before anything is shown
  if ((before.due > 0 || balBefore) && !before.paid) {
    const { recheckSolaBeforePay } = await import("@/lib/sola-confirm");
    if (await recheckSolaBeforePay(before.orders, id)) before = (await getPaymentGroup(id)) ?? before;
  }
  // The link rule (Abraham, Nov 13, 2026; preview until he approves the wording)
  const rules = linkRulesActive();
  if (rules && (await linkExpired(before.orders))) {
    const count = payingDays(before.orders, before.primary).reduce((n, d) => n + d.items.reduce((m, i) => m + i.qty, 0), 0);
    return (
      <main className="min-h-screen bg-hu-tint px-4 py-10 font-display text-hu-deep">
        <div className="mx-auto max-w-md rounded-2xl border-2 border-hu-deep bg-white p-6" data-link-expired>
          <h1 className="text-2xl font-extrabold">{titleCase(PAY_HEADING)}</h1>
          <h2 className="mt-3 text-xl font-bold">{titleCase(LINK_TEXT.expiredTitle)}</h2>
          <p className="mt-3">{LINK_TEXT.expiredBody(count)}</p>
          <form action={checkAgainAction.bind(null, id, t!)} className="mt-5">
            <button className="btn-dark w-full py-3" data-check-again>{titleCase(LINK_TEXT.checkButton)}</button>
          </form>
          {seen("page")}
        </div>
      </main>
    );
  }
  if (rules && !defer) await keepHoldWhileActive(before.orders.map((d) => d.order.id)); // opening the page is activity
  if (!(await ensureGroupPriced(before.orders.filter((d) => d.order.status === "PENDING_PAYMENT").map((d) => d.order.id)))) notFound();
  const group = await getPaymentGroup(id);
  if (!group) notFound();
  const full = group.primary;
  // Deep check Nov 27 #3/#24: the days being paid for (a day cancelled with nothing paid is not listed); the first day
  // still waiting decides the hold shown, so a cancelled first day never blocks paying for the others
  const days = payingDays(group.orders, full);
  const o = (days.find((d) => d.order.status === "PENDING_PAYMENT") ?? full).order;
  const due = group.due; // every rental day booked together, one charge
  const balance = await balanceOf(group); // B-20 gap: null while the switch is Off (today)
  // Books request B-20 (Dec 3, 2026): what the pay button charges (the deposit while deposits are active, else the amount
  // due as today) and, only then, the Owner's approved deposit words (never a draft, never new words)
  const depositSt = (await getSettings()) as unknown as Record<string, unknown>;
  const DR = await import("@/lib/deposit-rules");
  // Question (c), built Off: a one-day order with a plan pays its next part (the same as the pay button's server action)
  const planPart = !balance && group.orders.length === 1 ? await (await import("@/lib/payment-plan")).planLinkPart(depositSt, group.orders[0].order) : null;
  const charge = balance ? balance.cents : planPart ? Math.min(due, planPart.cents) : DR.linkChargeCents(group.orders, due, depositSt);
  // B-20 gap: the balance line only from the Owner's approved balance words (empty = nothing new shown)
  const depositLine = balance ? BL.balanceWordsText(depositSt, { paidCents: group.orders.filter((d) => balance.orderIds.includes(d.order.id)).reduce((n, d) => n + d.order.paidCents, 0), balanceCents: balance.cents, dueDate: balance.dueDate }) : charge < due ? DR.depositWordsText(depositSt, { depositCents: charge, balanceCents: due - charge, dueDate: DR.balanceDueDate([...group.orders].filter((d) => d.order.status === "PENDING_PAYMENT").map((d) => d.order.eventDate).sort()[0] ?? full.order.eventDate, depositSt) }) : null;
  // paid in full and confirmed (no day still waiting): the link is closed
  const paidInFull = (await import("@/lib/pay-link-state")).linkPaidInFull(group);
  // Items someone else booked (taken out when the customer checked availability again), with their nearest options
  const removed = rules && linkOptionsActive() ? await removedWithOptions(id) : [];
  const removedCount = removed.reduce((n, r) => n + r.qty, 0);
  // Live site while the Terms are still a draft: no Terms box. Decision 53 (Abraham, Dec 1, 2026, 10:41 PM ET): an order
  // with a delivery address shows this page with the billing box ("Billing address is the same as the delivery address",
  // unchecked) and no Terms box; with no delivery address there is no box to show, so straight to the secure page as before
  const payDelivery = full.order.deliveryAddress ?? days.find((d) => d.order.deliveryAddress)?.order.deliveryAddress ?? null;
  // WB-52: "review" shows this page (with the Setup box) even with no Terms box and no delivery address
  // Ideas #3 and #8 (Dec 4, 2026, both Off): the amount box for paying with more than one card and the tip box, worked
  // out here on the server; either one shows this page first (null = nothing new, as today)
  const XP = await import("@/lib/pay-extras");
  const xSt = (await getSettings()) as unknown as Record<string, unknown>;
  const waitingToPay = o.status === "PENDING_PAYMENT" && due > 0 && !balance;
  const tipBox = waitingToPay ? await XP.tipOffer(xSt, full.order.id) : null;
  const splitBox = waitingToPay && !depositLine ? await XP.splitOffer(xSt, group.orders.map((d) => d.order.id), charge, charge === due, group.orders[0].order.paidCents) : null;
  const reviewPage = String(((await getSettings()) as Record<string, unknown>).payReviewPageMode ?? "direct") === "review" || Boolean(tipBox || splitBox);
  // B-20: a deposit link always shows this page first (depositLine), so the customer reads the approved deposit words before paying
  // B-20 gap: the balance after a deposit, the same way (no hold: the items are booked; approved balance words show the page first)
  if (balance && !depositLine && !reviewPage && !(await (await import("@/lib/terms-scope")).termsOnFor("pay")) && !payDelivery) {
    const link = paymentLink({ orderId: full.order.id, amountCents: balance.cents, prefill: prefillFor(full, days, `#${orderNumber(full.order.id)}`), prefillSkip: (await getSettings()).payLinkPrefillSkip });
    if (link) await BL.recordBalanceLinkStart(full.order.id, balance.cents, balance.orderIds); // which days the notice pays
    if (link && defer)
      return (
        <main className="min-h-screen bg-hu-tint px-4 py-10 font-display text-hu-deep" data-to-card-page>
          <h1 className="text-center text-2xl font-extrabold">{titleCase(PAY_HEADING)}</h1>
          <noscript><meta httpEquiv="refresh" content={`0;url=${link}`} /></noscript>
          {seen("card", link)}
        </main>
      );
    if (link) redirect(link);
  }
  if (!reviewPage && !(await (await import("@/lib/terms-scope")).termsOnFor("pay")) && !payDelivery && o.status === "PENDING_PAYMENT" && due > 0) {
    if (!depositLine && rules && !defer) await holdForCardPage(group.orders.map((d) => d.order.id)); // straight to the card page: 10 minutes there
    const link = depositLine ? null : paymentLink({ orderId: full.order.id, amountCents: charge, prefill: prefillFor(full, days, `#${orderNumber(full.order.id)}`), prefillSkip: (await getSettings()).payLinkPrefillSkip /* Y32: blank = everything, as today */ });
    // W-02 On: the card-page minutes only once the page is really on screen, then straight on (no words added)
    if (link && defer)
      return (
        <main className="min-h-screen bg-hu-tint px-4 py-10 font-display text-hu-deep" data-to-card-page>
          <h1 className="text-center text-2xl font-extrabold">{titleCase(PAY_HEADING)}</h1>
          <noscript><meta httpEquiv="refresh" content={`0;url=${link}`} /></noscript>
          {seen("card", link)}
        </main>
      );
    if (link) redirect(link);
  }
  // Same-day orders (Abraham, Nov 27, 2026, 12:47 AM): the same notice as the phone, by customer service hours
  const sameDay = await (await import("@/lib/same-day-notice")).sameDayNoticeText(days.map((d) => d.order.eventDate));
  // B-20 gap: the confirmed days with a balance are listed like days still waiting (their lines, Paid So Far, Total Due)
  const breakdown = payBreakdown(balance ? group.orders.map((d) => (balance.orderIds.includes(d.order.id) ? { ...d, order: { ...d.order, status: "PENDING_PAYMENT" as const } } : d)) : group.orders);
  // One discount per order (Abraham, Dec 2, 2026, 12:04 AM, his approved words): only when a discount was left out
  const liveDays = group.orders.filter((d) => d.order.status !== "CANCELLED");
  const oneDiscount = await (await import("@/lib/discount-combine")).oneDiscountNotice(liveDays.map((d) => d.order.id), liveDays.reduce((n, d) => n + (d.order.totalCents ?? d.order.subtotalCents), 0));
  const pickupLine = writtenShabbos(await pickupSentenceFor(group.orders.filter((d) => d.order.status !== "CANCELLED").map((d) => d.order), (await getSettings()) as never)); // written: Shabbos (Abraham, Nov 30, 12:42 AM)
  // Website plan item 66 (Dec 2, 2026): this page's words from Admin (starting as today's)
  const payWords = (await import("@/lib/site-words")).siteWordsFrom((await getSettings()) as never).pay;
  // Setup on the pay page (Abraham, Dec 1, 2026): offered while a day still waits for payment and something is due
  const { setupService: setupServiceAny, setupLabel, isCustomerSetupNote } = await import("@/lib/setup-addon");
  // Payments decision Y47 (On to start = today): with Setup off on the website, the box is simply not offered
  const setupService = (await (await import("@/lib/money-alternatives")).setupOfferedOn("website")) ? setupServiceAny : async () => null;
  const setup = !paidInFull && o.status === "PENDING_PAYMENT" && due > 0 ? await setupService() : null;
  const setupChosen = Boolean(setup) && group.orders.some((d) => (d.services ?? []).some((x) => isCustomerSetupNote(x.note)));
  // Setup's price for the items of the day it goes on (the first still waiting): first item + each additional item
  const setupDay = days.find((d) => d.order.status === "PENDING_PAYMENT") ?? full;
  const setupItems = setupDay.items.reduce((n, i) => n + i.qty, 0);
  // inside or outside Kiryas Joel (Abraham, Dec 1, 2026, 3:53 PM ET): the same check as the delivery price
  const setupKj = setup ? await (await import("@/lib/setup-addon")).setupInKj(setupDay.order.deliveryAddress ?? full.order.deliveryAddress ?? full.customer?.address ?? null) : true;
  const addTime = rules && o.status === "PENDING_PAYMENT" && due > 0 ? await addTimeProps(id, group.orders.map((d) => d.order.id)) : null;
  return (
    <main className="min-h-screen bg-hu-tint px-4 py-10 font-display text-hu-deep">
      <div className="mx-auto max-w-md rounded-2xl border-2 border-hu-deep bg-white p-6">
        <h1 className="text-2xl font-extrabold">{titleCase(PAY_HEADING)}</h1>
        <h2 className="mt-2 text-xl font-bold">{titleCase(payWords.reviewTitle.replace("{number}", String(orderNumber(id))))}</h2>
        {sameDay && <p className="mt-3 rounded-xl bg-hu-tint p-3 text-sm" data-same-day-notice>{sameDay}</p>}
        {/* Abraham, Nov 27, 2026 (item 4): the lines add up to Total due; each heading only when it has lines */}
        {breakdown.days.map((day) => (
          <section key={day.orderId} data-pay-day className="mt-4 border-t border-hu-deep/15 pt-3 first:border-t-0">
            <div className="text-sm">
              <span className="block"><b>Delivery:</b> <DualDate iso={day.eventDate} stack /></span>
              <span className="mt-1 block"><b>Pickup:</b> <DualDate iso={day.pickupDate} stack /></span>
            </div>
            <ul className="mt-3 space-y-1 text-sm">
              {day.lines.map((l, n) => (
                <li key={n} className="flex justify-between" data-pay-line>
                  <span>
                    {writtenShabbos(l.label)}
                    {l.note ? <span className="block text-xs text-hu-deep/70">{writtenShabbos(l.note)}</span> : null}
                  </span>
                  <span>{money(l.cents)}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {breakdown.discounts.length > 0 && (
          <section data-pay-group="discount" className="mt-4 border-t border-hu-deep/15 pt-3">
            <h2 className="text-sm font-extrabold">{titleCase(BREAKDOWN_LABELS.discount)}</h2>
            <ul className="mt-1 space-y-1 text-sm">
              {breakdown.discounts.map((l, n) => (
                <li key={n} className="flex justify-between font-semibold" data-pay-discount>
                  <span>{writtenShabbos(l.label)}</span>
                  <span>-{money(-l.cents)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {oneDiscount && (
          <p className="mt-3 rounded-lg bg-hu-tint px-3 py-2 text-sm" data-one-discount={oneDiscount.kind}>
            {oneDiscount.text}
          </p>
        )}
        {breakdown.alreadyPaid.length > 0 && (
          <section data-pay-group="already-paid" className="mt-4 border-t border-hu-deep/15 pt-3">
            <h2 className="text-sm font-extrabold">{titleCase(BREAKDOWN_LABELS.alreadyPaid)}</h2>
            <ul className="mt-1 space-y-1 text-sm text-hu-deep/80">
              {breakdown.alreadyPaid.map((l, n) => (
                <li key={n} className="flex justify-between gap-3" data-pay-already-paid>
                  <span>{writtenShabbos(l.label)}</span>
                  <span className="shrink-0 font-semibold">{titleCase(BREAKDOWN_LABELS.alreadyPaid)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {breakdown.paidSoFarCents > 0 && (
          <section data-pay-group="partial" className="mt-4 border-t border-hu-deep/15 pt-3">
            <h2 className="text-sm font-extrabold">{titleCase(BREAKDOWN_LABELS.partial)}</h2>
            <ul className="mt-1 text-sm">
              <li className="flex justify-between" data-pay-paid-so-far>
                <span>{titleCase(BREAKDOWN_LABELS.paidSoFar)}: {money(breakdown.paidSoFarCents)}</span>
                <span>-{money(breakdown.paidSoFarCents)}</span>
              </li>
            </ul>
          </section>
        )}
        {/* Setup (Abraham, Dec 1, 2026, 1:45 PM ET): the Owner's Setup service from Admin > Services, name and price only;
            not shown without an active Setup service with a price, or once nothing is left to pay */}
        {setup && <SetupChoice orderId={id} token={t!} label={setupLabel(setup, setupItems, setupKj, await (await import("@/lib/setup-addon")).setupCentsForOrder(setup, setupDay.order.id, [], setupKj))} chosen={setupChosen} />}
        <ul className="mt-3 text-sm">
          <li className="flex justify-between border-t pt-2 text-base font-bold"><span>{titleCase(BREAKDOWN_LABELS.totalDue)}</span><span>{money(balance ? balance.cents : due)}</span></li>
        </ul>
        {/* New plan CR-A-315 (customerNoteOn, Off): the staff's note for the customer, as typed; staff notes never show */}
        {(await import("@/lib/customer-note")).customerNotesFor((await getSettings()) as unknown as Record<string, unknown>, liveDays.map((d) => d.order)).map((n) => <p key={n} data-customer-note className="mt-3 whitespace-pre-line rounded-lg bg-hu-tint px-3 py-2 text-sm">{n}</p>)}
        {depositLine && <p data-deposit-words className="mt-3 whitespace-pre-line rounded-lg bg-hu-tint px-3 py-2 text-sm font-semibold">{depositLine}</p>}
        <p data-rental-window className="mt-3 rounded-lg bg-hu-tint px-3 py-2 text-sm">
          {DELIVERY_SENTENCE} {pickupLine}
        </p>
        {removed.length > 0 && (
          <section data-link-removed className="mt-5 rounded-xl border-2 border-sun bg-[#FFF8E1] p-4">
            <h2 className="text-lg font-extrabold">{LINK_TEXT.gone(removedCount)}</h2>
            {removed.some((r) => r.options.length) && <p className="mt-2 text-sm">{LINK_TEXT.optionsIntro}</p>}
            {removed.map((r) => (
              <div key={r.index} className="mt-3" data-link-removed-item>
                <div className="text-sm font-bold">
                  {r.qty} × {r.name}, <DualDate iso={r.eventDate} />
                </div>
                <div className="mt-2 space-y-2" data-link-options>
                  {r.options.map((x) => (
                    <form key={`${x.productId}-${x.date}`} action={chooseOptionAction.bind(null, id, t!, r.index, x.productId, x.date)}>
                      <button className="btn-ghost w-full justify-start py-3 text-left" data-link-option={x.kind}>
                        <span>
                          {x.name} on <DualDate iso={x.date} /> ({money(x.priceCents)})
                        </span>
                      </button>
                    </form>
                  ))}
                </div>
              </div>
            ))}
            <p className="mt-3 text-sm" data-link-gone>{LINK_TEXT.goneCall}</p>
          </section>
        )}
        {rules && held && due > 0 && <p data-held-again className="mt-4 rounded-lg bg-[#e5f4e4] px-3 py-2 text-sm font-semibold">{LINK_TEXT.heldAgain(o.holdExpiresAt ? minutesLeft(o.holdExpiresAt) : await linkHoldMinutes(linkHoldKindOf(o)))}</p>}
        {/* Q17: the time actually left; with 1 minute or less left the line is left out (never "1 minutes"; the add-time button shows then) */}
        {rules && o.status === "PENDING_PAYMENT" && due > 0 && !(o.holdExpiresAt && minutesLeft(o.holdExpiresAt) < 2) && <p data-card-note className="mt-3 text-sm">{LINK_TEXT.cardNote(o.holdExpiresAt ? minutesLeft(o.holdExpiresAt) : await linkHoldMinutes(linkHoldKindOf(o)), (await (await import("@/lib/late-payment")).payTimer()).start, !(await (await import("@/lib/late-payment")).cardPageExtraGiven(group.orders.map((d) => d.order.id))))}</p>}
        {/* Payments audit (Dec 2, 2026): the Owner's own paid-by-hand methods, only while his switch is on (off to start) */}
        {o.status === "PENDING_PAYMENT" && due > 0 && !paidInFull && (await (async () => {
          const { payLinkMethods } = await import("@/lib/payment-methods");
          const st = await getSettings();
          const own = payLinkMethods(st as never, { cashHidden: (o as { cashHidden?: boolean }).cashHidden });
          return own.length ? (
            <section data-pay-own-methods className="mt-4 rounded-lg border border-hu-deep/15 px-3 py-2 text-sm">
              <h2 className="font-extrabold">{titleCase(String(st.payLinkOwnMethodsTitle ?? "").trim() || "Other Ways to Pay")}</h2>
              <ul className="mt-1 space-y-1">{own.map((m) => <li key={m.key} data-pay-own-method={m.key}><b>{m.name}:</b> {m.instructions}</li>)}</ul>
            </section>
          ) : null;
        })())}
        {/* Payments A97 (giftCardPayPageOn and giftCardsOn, Off to start): the gift card box, only with approved words */}
        {o.status === "PENDING_PAYMENT" && due > 0 && !paidInFull && (await (async () => {
          const words = (await import("@/lib/payments-parked")).giftCardBoxWords((await getSettings()) as unknown as Record<string, unknown>);
          if (!words) return null;
          const { default: GiftCardBox } = await import("./GiftCardBox");
          return <GiftCardBox orderId={id} token={t!} words={words} dueText={(due / 100).toFixed(2)} />;
        })())}
        {/* Deep check Nov 30 17:58 D12: worked out once (it ran twice; a hold ending between the two showed an empty button) */}
        {addTime && <AddTimeButton orderId={id} token={t!} {...addTime} />}
        {seen("page")}
        <div className="mt-6">
          {/* Hark for Abraham, Nov 30, 2026, 10:21 PM: a link paid in full is closed and shows the paid confirmation (Abraham's
              approved /paid line, Settings > Wording), never the pay form or "not waiting for payment" */}
          {paidInFull ? <p className="font-semibold" data-link-paid>{String((await getSettings()).paidConfirmedLine ?? "").trim() || "Thank you, your payment was received and your order is confirmed."}</p> : (o.status === "PENDING_PAYMENT" && due > 0) || balance ? <PayForm greyLine={(await import("@/lib/decided-alternatives")).greyLineFor("pay", (await getSettings()) as never, (await import("@/lib/sms-grey-line")).SMS_GREY_LINE)} orderId={id} token={t!} consent={{ transactionalText: webConsentCopy().transactional, marketingText: webConsentCopy().marketing, smsNumber: smsNumberDisplay() }} deliveryAddress={payDelivery} words={{ button: payWords.button, pending: payWords.buttonPending, secureLine: payWords.secureLine }} askTerms={await (await import("@/lib/terms-scope")).termsOnFor("pay")} billingBox={(await import("@/lib/pay-alternatives")).billingBoxMode((await getSettings()) as Record<string, unknown>)} saveCardLabel={(await (await import("@/lib/saved-card")).savedCardOffered()) ? (await import("@/lib/saved-card")).SAVED_CARD_AGREE_PROPOSED : null} tip={tipBox} split={splitBox} /> : removed.length ? null : <p className="font-semibold">{payWords.notWaiting}</p>}
        </div>
      </div>
    </main>
  );
}
