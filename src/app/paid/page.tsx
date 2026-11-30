import { writtenShabbos } from "@/lib/written-shabbos";
import { firstParams } from "@/lib/filter-params";
import { BUSINESS_NAME, config } from "@/lib/config";
import { HEADER_LOGO } from "@/components/site/parts";
import DualDate from "@/components/DualDate";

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
  const group = orderId ? await getPaymentGroup(orderId).catch(() => null) : null;
  const paidNow = Boolean(group?.paid && group.orders.some((d) => d.order.paidCents > 0));
  const ref = (sp.xRefNum ?? "").trim();
  const showLines = paidNow && ref !== "" && group!.orders.some((d) => d.order.solaRefNum === ref);
  let lines: { days: { orderId: number; eventDate: string; pickupDate: string; lines: { label: string; cents: number; note?: string }[] }[]; discounts: { label: string; cents: number }[] } | null = null;
  if (showLines) {
    await (await import("@/lib/customer-words")).loadWords();
    const { payBreakdown } = await import("@/lib/pay-breakdown");
    const b = payBreakdown(group!.orders as never, { paidNowCents: 0 });
    lines = { days: b.days, discounts: b.discounts };
  }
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
          ) : declined && !paidNow ? (
            <>
              <h1 className="text-2xl font-black">Payment Did Not Go Through</h1>
              <p className="mt-2">Please try the link again, or call us at {config.hotlineDisplay}.</p>
            </>
          ) : (
            <>
              <h1 className="text-2xl font-black">Thank You!</h1>
              <p className="mt-2">
                {orderId ? `Order ${invoice!.trim().replace(/^HU-/i, "#")}` : "Your order"} is being confirmed. You will receive a
                text as soon as it&apos;s done.
              </p>
              {lines && (
                <div className="mt-5 text-left text-sm" data-paid-lines>
                  {lines.days.map((day) => (
                    <section key={day.orderId} className="mt-3 border-t border-[#123D73]/15 pt-3 first:mt-0 first:border-t-0 first:pt-0" data-paid-day>
                      <span className="block"><b>Delivery:</b> <DualDate iso={day.eventDate} stack /></span>
                      <span className="mt-1 block"><b>Pickup:</b> <DualDate iso={day.pickupDate} stack /></span>
                      <ul className="mt-2 space-y-1">
                        {day.lines.map((l, n) => (
                          <li key={n} className="flex justify-between gap-3" data-paid-line>
                            <span>{writtenShabbos(l.label)}{l.note ? <span className="block text-xs opacity-70">{writtenShabbos(l.note)}</span> : null}</span>
                            <span className="shrink-0">${(l.cents / 100).toFixed(2)}</span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                  {lines.discounts.map((l, n) => (
                    <p key={n} className="mt-2 flex justify-between gap-3 font-semibold" data-paid-discount><span>{writtenShabbos(l.label)}</span><span className="shrink-0">-${(-l.cents / 100).toFixed(2)}</span></p>
                  ))}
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
