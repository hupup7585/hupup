import { writtenShabbos } from "@/lib/written-shabbos";
import { firstParams } from "@/lib/filter-params";
import { BUSINESS_NAME, config } from "@/lib/config";
import { HEADER_LOGO } from "@/components/site/parts";
import DualDate from "@/components/DualDate";
import PaidRecheck from "./PaidRecheck";
import { orderNumber } from "@/lib/orders";
import { titleCase } from "@/lib/title-case";

export const dynamic = "force-dynamic";
export const metadata = { title: "Thank You | Hup Up Attractions", description: "Your Hup Up Attractions payment is being confirmed.", robots: { index: false, follow: false } };

/**
 * Where Sola's PaymentSITE sends the customer after paying (or after a payment that did not go through). Confirmation
 * itself comes from the webhook. Brand look (Abraham, Nov 17, 2026): the website logo on plain white, brand colors
 * #FFD84D, #8CCBFF, white and #123D73. Wording unchanged.
 */
export default async function Paid({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = firstParams(await searchParams); // T23: a value given twice
  const invoice = sp.invoice || sp.xInvoice;
  const declined = sp.xResult && sp.xResult !== "A";
  // Nov 24, 2026: the old test link (dev=1, no card step) on the live site never says thank you
  const { devPaymentFallbackAllowed, PAYMENT_UNAVAILABLE } = await import("@/lib/sola");
  const devLink = sp.dev === "1" && !devPaymentFallbackAllowed();
  // Board (Nov 29, 2026): a late Sola approval (card not confirmed, then the link) can bring the customer here with an
  // earlier try's "not approved" result while the order is paid: a paid order always shows the thank-you, never "did
  // not go through" (and this page never has a pay button). When Sola's reference matches the order, its paid lines
  // show too (the same lines as the pay page, second-day lines included); without that match nothing about the order
  // is shown, so no one can look at someone else's order by changing the number.
  const { orderIdFromInvoice } = await import("@/lib/sola");
  const orderId = invoice ? orderIdFromInvoice(invoice) : null;
  const { getPaymentGroup } = await import("@/lib/orders");
  // Order 1094 (Nov 29, 2026): coming back from the card page, the order is checked in Sola's own report (never by
  // this URL alone); an approved sale not recorded yet is recorded now, as Sola's notice would (src/lib/sola-confirm.ts)
  if (orderId) {
    const before = await getPaymentGroup(orderId).catch(() => null);
    // Deep check Nov 29 14:58 V39-10: only an order whose card page may really be out (as the Admin order page checks),
    // so a typed /paid?invoice=HU-n cannot make the site call Sola's report for any order
    const { worthSolaCheck } = await import("@/lib/sola-confirm");
    const worth = before && !before.paid ? (await Promise.all(before.orders.map((d) => worthSolaCheck(d.order).catch(() => false)))).some(Boolean) : false;
    if (worth) await (await import("@/lib/sola-confirm")).confirmFromSolaQuick(orderId, "customer back from the card page").catch(() => null);
  }
  let group = orderId ? await getPaymentGroup(orderId).catch(() => null) : null;
  // W19 (00:00 deep check), fixed Nov 30 06:00 list: whether the order is paid counts only on a signed return (Sola's return
  // address carries the pay link's token, or Sola's reference matches); a typed /paid?invoice=HU-n&xResult=D for anyone
  // else's order number no longer tells paid from not paid
  const paidNow = Boolean(group?.paid && group.orders.some((d) => d.order.paidCents > 0));
  const ref = (sp.xRefNum ?? "").trim();
  // Abraham, Nov 30, 2026, 12:44 AM ET: the order shows only on a signed return (the token on the return address, made
  // with this order's number) or when Sola's reference matches a payment on it; a typed or changed address shows nothing
  const { verifyPayToken } = await import("@/lib/rental-terms");
  const signed = Boolean(orderId && group && (verifyPayToken(orderId, sp.t) || (ref !== "" && group.orders.some((d) => d.order.solaRefNum === ref))));
  // Card statuses (Abraham, Dec 2, 2026, 3:01 PM ET): Sola returned approved on a signed return, but the sale is not in
  // Sola's records yet: the order is marked Card Approved (held, nothing counted as paid) until Sola's notice or report
  // confirms it. What the customer sees here is unchanged.
  if (signed && orderId && group && !group.paid && sp.xResult === "A" && ref) {
    const { parseMoneyToCents } = await import("@/lib/money");
    const hd = await (async () => (await import("next/headers")).headers())().catch(() => new Headers());
    const ip = (hd.get("x-forwarded-for") ?? "").split(",")[0].trim() || hd.get("x-real-ip") || null;
    const marked = await (await import("@/lib/card-status")).markCardApproved(orderId, { ref, cents: parseMoneyToCents(sp.xAuthAmount || sp.xAmount || ""), source: "back from Sola's card page", ip, userAgent: hd.get("user-agent") }).catch(() => []);
    if (marked.length) group = await getPaymentGroup(orderId).catch(() => group);
  }
  // Sola auto-match (Abraham, Dec 3, 2026): an order Card Approved is matched by Sola's reference right away (at most
  // 5 seconds here; the order page and the scheduler keep trying)
  if (signed && orderId && group && !group.paid && group.orders.some((d) => d.order.paymentResult === "card_approved")) {
    const { autoMatchOrder } = await import("@/lib/sola-automatch");
    const m = await Promise.race([autoMatchOrder(orderId, { source: "card return page" }), new Promise<null>((r) => setTimeout(() => r(null), 5000))]).catch(() => null);
    if (m?.result === "recorded" || m?.result === "ambiguous") group = await getPaymentGroup(orderId).catch(() => group);
  }
  // "Confirmed" only when the Sola approval is recorded on the order (Sola's notice or Sola's own report): paid, with
  // Sola's reference saved; never for an unrecorded payment
  const live = group ? group.orders.filter((d) => !(d.order.status === "CANCELLED" && d.order.paidCents === 0)) : [];
  // (a balance can remain, e.g. a deposit: the order is confirmed and the line shows, with the balance under the order)
  const waitingStatus = (s: string) => s === "PENDING_PAYMENT" || s === "HOLD" || s === "NEEDS_ATTENTION";
  const recorded = Boolean(signed && live.length && live.some((d) => d.order.paidCents > 0 && d.order.solaRefNum) && !live.some((d) => waitingStatus(d.order.status)));
  const totalPaidCents = live.reduce((n, d) => n + d.order.paidCents, 0);
  const balanceCents = live.reduce((n, d) => n + Math.max(0, (d.order.totalCents ?? d.order.subtotalCents) - d.order.paidCents), 0);
  const tries = Math.max(0, Math.min(12, Math.round(Number(sp.w ?? 0)) || 0));
  let lines: { days: { orderId: number; eventDate: string; pickupDate: string; lines: { label: string; cents: number; note?: string }[] }[]; discounts: { label: string; cents: number }[] } | null = null;
  if (signed) {
    await (await import("@/lib/customer-words")).loadWords();
    const { payBreakdown } = await import("@/lib/pay-breakdown");
    const b = payBreakdown(live as never, { paidNowCents: 0 });
    lines = { days: b.days, discounts: b.discounts };
  }
  // One discount per order (Abraham, Dec 2, 2026, 12:04 AM, his approved words): only when a discount was left out
  const oneDiscount = signed ? await (await import("@/lib/discount-combine")).oneDiscountNotice(live.map((d) => d.order.id), live.reduce((n, d) => n + (d.order.totalCents ?? d.order.subtotalCents), 0)) : null;
  // Abraham, Nov 30, 2026, 12:56 and 12:57 PM ET: the key facts in a calm summary card (label and value rows, values
  // semibold): delivery and pickup times, the delivery address and the someone-home line (delivery only)
  const { websiteSettings: getSettings } = await import("@/lib/setting-options"); // deep check addendum: Website channel rules
  const summary = signed ? (await import("@/lib/paid-summary")).paidSummary(orderNumber(orderId!), live as never, (await getSettings()) as never) : null;
  const extras = (await import("@/lib/paid-extras")).paidExtras((await getSettings()) as Record<string, unknown>);
  const fileToken = signed && orderId && (extras.calendar || extras.pdf) ? (await import("@/lib/rental-terms")).payToken(orderId) : "";
  const confirmedLine = String((await getSettings()).paidConfirmedLine ?? "").trim() || "Thank you, your payment was received and your order is confirmed.";
  const money = (c: number) => `$${(c / 100).toFixed(2)}`;
  // Website plan item 66 (Dec 2, 2026): this page's words from Admin (starting as today's)
  const pw = (await import("@/lib/site-words")).siteWordsFrom((await getSettings()) as never).pay;
  const pendingWords = signed ? (await import("@/lib/pay-alternatives")).paidPendingWords((await getSettings()) as Record<string, unknown>, orderId ? `Order ${invoice!.trim().replace(/^HU-/i, "#")}` : "Your order") : null;
  return (
    <main className="grid min-h-screen place-items-center bg-[#8CCBFF] px-4 py-10" data-paid-page>
      <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white text-center shadow-2xl ring-1 ring-black/5">
        <div className="bg-white px-8 pb-5 pt-8">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={HEADER_LOGO.src} srcSet={HEADER_LOGO.srcSet} width={91} height={96} alt="Hup Up Attractions" className="mx-auto h-24 w-auto" data-brand-logo />
        </div>
        <div className="h-1.5 bg-[#FFD84D]" aria-hidden />
        <div className="px-8 pb-8 pt-6 text-[#123D73]">
          {devLink ? (
            <>
              <h1 className="text-2xl font-black" data-payment-unavailable>{PAYMENT_UNAVAILABLE}</h1>
              <p className="mt-2">{config.hotlineDisplay}</p>
            </>
          ) : declined && !(signed && paidNow) ? (
            <>
              <h1 className="text-2xl font-black">{titleCase(pw.failedTitle)}</h1>
              <p className="mt-2">{pw.failedLine.replace("{phone}", config.hotlineDisplay)}</p>
            </>
          ) : (
            <>
              {recorded ? (
                <h1 className="text-2xl font-black" data-paid-confirmed>{confirmedLine}</h1>
              ) : (
                <>
                  <h1 className="text-2xl font-black">{titleCase(pw.paidThanks)}</h1>
                  {/* Y34 (Dec 3, 2026): the Owner's waiting words, only with the switch On and the draft filled in; else as today */}
                  {pendingWords ? <p className="mt-2" data-paid-pending>{pendingWords}</p> : <p className="mt-2">{pw.paidBeingConfirmed.replace("{order}", orderId ? `Order ${invoice!.trim().replace(/^HU-/i, "#")}` : "Your order")}</p>}
                  {signed && <PaidRecheck tries={tries} />}
                </>
              )}
              {lines && summary && (
                <div className="mt-5 overflow-hidden rounded-2xl border border-[#8CCBFF]/60 text-left text-sm" data-paid-lines>
                  <div className="h-1 bg-[#FFD84D]" aria-hidden />
                  <div className="divide-y divide-[#123D73]/10 px-4">
                    <p className="py-2.5 font-bold" data-paid-order>{`Order ${summary.number}`}</p>
                    {lines.days.map((day) => {
                      // Deep check Nov 30 15:00 C19: each day's delivery details by its own order, never by position (a
                      // cancelled day with money on it is in the summary but not in the lines)
                      const f = summary.days.find((x) => x.orderId === day.orderId);
                      return (
                        <section key={day.orderId} className="py-1" data-paid-day>
                          <dl>
                          <div className="flex justify-between gap-3 py-1.5" data-paid-delivery>
                            <dt className="text-[#4A6A8F]">Delivery</dt>
                            <dd className="text-right font-bold">
                              <DualDate iso={day.eventDate} stack />
                              {f && <span className="block" data-paid-delivery-time>{f.deliveryTime}</span>}
                              {f?.address && <span className="block font-normal" data-paid-address>{f.address}</span>}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-3 py-1.5" data-paid-pickup>
                            <dt className="text-[#4A6A8F]">Pickup</dt>
                            <dd className="text-right font-bold">
                              <DualDate iso={day.pickupDate} stack />
                              {f && <span className="block" data-paid-pickup-time>{f.pickupTime}</span>}
                            </dd>
                          </div>
                          </dl>
                          <ul className="space-y-1 py-1.5">
                            {day.lines.map((l, k) => (
                              <li key={k} className="flex justify-between gap-3" data-paid-line>
                                <span>{writtenShabbos(l.label)}{l.note ? <span className="block text-xs opacity-70">{writtenShabbos(l.note)}</span> : null}</span>
                                <span className="shrink-0 font-semibold">${(l.cents / 100).toFixed(2)}</span>
                              </li>
                            ))}
                          </ul>
                        </section>
                      );
                    })}
                    {lines.discounts.map((l, n) => (
                      <p key={n} className="flex justify-between gap-3 py-2 font-semibold" data-paid-discount><span>{writtenShabbos(l.label)}</span><span className="shrink-0">-${(-l.cents / 100).toFixed(2)}</span></p>
                    ))}
                    {oneDiscount && <p className="py-2 text-sm" data-one-discount={oneDiscount.kind}>{oneDiscount.text}</p>}
                    <dl className="flex justify-between gap-3 py-2.5 font-bold" data-paid-total><dt>Total Paid</dt><dd className="shrink-0">{money(totalPaidCents)}</dd></dl>
                    {balanceCents > 0 && <dl className="flex justify-between gap-3 py-2.5 font-bold" data-paid-balance><dt>Balance</dt><dd className="shrink-0">{money(balanceCents)}</dd></dl>}
                  </div>
                  {summary.someoneHome && <p className="bg-[#F2F8FF] px-4 py-3 font-semibold" data-paid-someone-home>{summary.someoneHome}</p>}
                </div>
              )}
              {/* Deep check W-15: Add to Calendar and the receipt PDF, each Off until Abraham approves the words */}
              {summary && paidNow && (extras.calendar || extras.pdf) && (
                <div className="mt-4 flex flex-wrap justify-center gap-3" data-paid-extras>
                  {extras.calendar && <a href={`/paid/file?order=${orderId}&t=${fileToken}&f=ics`} className="rounded-full border-2 border-[#123D73] px-5 py-2 font-bold" data-paid-calendar>{titleCase(extras.calendar)}</a>}
                  {extras.pdf && <a href={`/paid/file?order=${orderId}&t=${fileToken}&f=pdf`} className="rounded-full border-2 border-[#123D73] px-5 py-2 font-bold" data-paid-pdf>{titleCase(extras.pdf)}</a>}
                </div>
              )}
            </>
          )}
          <p className="mt-6 text-sm font-semibold">{BUSINESS_NAME} · {config.hotlineDisplay}</p>
        </div>
      </div>
    </main>
  );
}
