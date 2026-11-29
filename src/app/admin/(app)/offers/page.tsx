import { fourthSundayDeliveryCents } from "@/lib/offer-delivery";
import { trustedMsg } from "@/lib/url-message";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { MUTZE_PERIODS, MUTZE_PERIOD_LABEL, MUTZE_PRICE_KEY, PHONE_MUTZE_REGULAR_WORDING_APPROVED, mutzeExample, mutzeLabel, parseMutzeRule } from "@/lib/mutze-price";
import { saveHolidayRentalsAction, saveMutzePriceAction, saveOffersAction, saveOffersIntroAction } from "./actions";

/** Offers (Owner only): its own page in the side menu, under Catalog (Abraham, Nov 17, 2026). */
export default async function OffersPage({ searchParams }: { searchParams: Promise<{ ok?: string; oks?: string }> }) {
  await requireOwner();
  const sp = await searchParams;
  const settings = await getSettings();
  // Abraham, Nov 27, 2026, 1:36 AM: the 4th Sunday's delivery = twice the zone's regular price (Delivery settings)
  const usd4 = (kind: "local" | "area" | "outside") => `$${(fourthSundayDeliveryCents(kind, settings as never) / 100).toFixed(2)}`;
  return (
    <div className="w-full">
      <h1 className="text-2xl font-black sm:text-3xl">Offers</h1>
      <p className="mb-5 mt-1 text-muted" data-offers-intro>{String(settings.offersIntro || "").trim() || "Turn each offer on or off here. Customers only get the offers that are on."}</p>
      {trustedMsg(sp.ok, sp.oks) && <p className="mb-4 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]">{trustedMsg(sp.ok, sp.oks)}</p>}
      <section className="card mb-5 p-5" data-offers>
        <form action={saveOffersAction} className="grid gap-2">
          <label className="flex items-start gap-2"><input type="checkbox" name="laserThirdSetHalfOn" defaultChecked={settings.laserThirdSetHalfOn !== false} className="mt-1" /> <span><b>Laser tag: every third set half price.</b> On: every 3rd full set (maze with guns) is half price, and every 3rd extra gun set is half price, counted apart. It adds together with the other offers (Abraham, Nov 26, 2026): the half price is in the set price, and an offer such as Thursday to Sunday is worked out on top. Off: no third-set discount, and the phone does not offer the third gun set at half price.</span></label>
          <label className="flex items-start gap-2"><input type="checkbox" name="offerThuSunOn" defaultChecked={Boolean(settings.offerThuSunOn)} className="mt-1" /> <span><b>Thursday to Sunday: 1.5 times the rental.</b> One booking, delivered Thursday, picked up Monday (New booking shows the choice on a Thursday).</span></label>
          <label className="flex items-start gap-2"><input type="checkbox" name="offerFourthSundayOn" defaultChecked={Boolean(settings.offerFourthSundayOn)} className="mt-1" /> <span><b>4th Sunday free.</b> After 3 Sundays in a row, the 4th Sunday&rsquo;s rental is free (the cheapest item). Delivery on the 4th Sunday is exactly twice the regular delivery price of the house&rsquo;s zone (from Delivery settings), so it follows any price change: today Kiryas Joel {usd4("local")}, nearby towns {usd4("area")}, anywhere else in Orange County {usd4("outside")}. Thursday to Sunday bookings don&rsquo;t count as Sundays.</span></label>
          <button className="btn-dark mt-1 w-fit">Save offers</button>
        </form>
      </section>
      {/* The intro line above, editable (Abraham, Nov 26, 2026) */}
      <details className="mb-5" data-offers-intro-edit>
        <summary className="cursor-pointer text-sm font-semibold text-navy">Edit the line at the top of this page</summary>
        <form action={saveOffersIntroAction} className="mt-2 grid gap-2">
          <textarea name="offersIntro" rows={2} maxLength={500} defaultValue={String(settings.offersIntro)} className="input" />
          <button className="btn-dark w-fit">Save the line</button>
        </form>
      </details>
      {/* Chanukah and Chol Hamoed rentals (Abraham, Nov 18, 2026, approved) */}
      <section className="card mb-5 p-5" data-holiday-rentals>
        <h2 className="text-xl font-black">Chanukah and Chol Hamoed rentals</h2>
        <p className="mb-3 mt-1 text-sm text-muted">One price per booking day, picked up the next morning. A Friday rental is one full day, picked up after Shabbes. We are closed on Shabbes all year. Mutze Shabbes bookings start once their phone lines are approved.</p>
        <form action={saveHolidayRentalsAction} className="grid gap-3 sm:grid-cols-2">
          <label className="flex items-start gap-2"><input type="checkbox" name="holidayPerDayChanukah" defaultChecked={settings.holidayPerDayChanukah !== false} className="mt-1" /> <span><b>Per-day pricing during Chanukah</b></span></label>
          <label className="flex items-start gap-2"><input type="checkbox" name="holidayPerDayCholHamoed" defaultChecked={settings.holidayPerDayCholHamoed !== false} className="mt-1" /> <span><b>Per-day pricing during Chol Hamoed</b></span></label>
          <label className="flex items-start gap-2 sm:col-span-2"><input type="checkbox" name="holidayNoPromos" defaultChecked={settings.holidayNoPromos !== false} className="mt-1" /> <span><b>No promos, discounts or offers</b> during Chanukah and Chol Hamoed</span></label>
          <label className="block"><span className="label">Friday pickup: minutes after Shabbes ends</span><input name="holidayPickupAfterShabbesMin" type="number" min={0} max={300} defaultValue={String(settings.holidayPickupAfterShabbesMin)} className="input" /></label>
          <label className="block"><span className="label">Mutze Shabbes delivery: minutes after Shabbes ends</span><input name="holidayMutzeDeliveryAfterMin" type="number" min={0} max={360} defaultValue={String(settings.holidayMutzeDeliveryAfterMin)} className="input" /></label>
          <label className="block"><span className="label">Sunday pickup time (after Mutze Shabbes)</span><input name="holidaySundayPickup" type="time" defaultValue={String(settings.holidaySundayPickup)} className="input" /></label>
          <label className="block"><span className="label">Friday plus Mutze Shabbes, days charged</span><input name="holidayFridayMutzeDays" type="number" step="0.5" min={1} max={3} defaultValue={String(settings.holidayFridayMutzeDays)} className="input" /></label>
          <label className="block"><span className="label">Mutze Shabbes alone, days charged</span><input name="holidayMutzeAloneDays" type="number" step="0.5" min={0.5} max={3} defaultValue={String(settings.holidayMutzeAloneDays)} className="input" /></label>
          <div className="sm:col-span-2"><button className="btn-dark w-fit">Save</button></div>
        </form>
      </section>
      {/* Mutze Shabbes price (Abraham, Nov 28, 2026, 10:38 PM): mutzePriceChanukah, mutzePriceCholHamoed, mutzePriceRegular; and the phone's regular-weeks switch (10:40 PM) */}
      <section className="card mb-5 p-5" data-mutze-price>
        <h2 className="text-xl font-black">Mutze Shabbes price</h2>
        <p className="mb-3 mt-1 text-sm text-muted">
          A Mutze Shabbes booking is delivered Saturday night after Shabbes and picked up Sunday morning. Its price is worked out from each item&rsquo;s one-day price, with its own choice for Chanukah, Chol Hamoed and regular weeks. <b>Percent</b>: a whole percent from 1 to 200 of the one-day price (100 = the full one-day price, 75 = 25 percent off). <b>Minus</b>: the one-day price minus a dollar amount (minus $20.00 on a $100.00 item = $80.00), never below $0.00. The same price is used on New booking, the cart, payment links, invoices, receipts and Bookkeeping, and the receipt and invoice show a line naming it, for example &ldquo;Mutze Shabbes price (75% of one-day price)&rdquo;. Not changed here: Friday plus Mutze Shabbes (its days setting above) and a booking kept past Sunday morning. Changes apply to new bookings; orders already made keep their price.
        </p>
        <form action={saveMutzePriceAction} className="grid gap-4">
          {MUTZE_PERIODS.map((p) => {
            const r = parseMutzeRule((settings as Record<string, unknown>)[MUTZE_PRICE_KEY[p]]);
            return (
              <fieldset key={p} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-[10rem_1fr_10rem] sm:items-end" data-mutze-period={p}>
                <legend className="px-1 font-bold">{MUTZE_PERIOD_LABEL[p]}</legend>
                <label className="block"><span className="label">How it is priced</span>
                  <select name={`${p}Mode`} defaultValue={r.mode} className="input"><option value="percent">Percent of one-day price</option><option value="minus">One-day price minus</option></select>
                </label>
                <label className="block"><span className="label">Percent (1 to 200) or dollars to take off</span>
                  <input name={`${p}Value`} inputMode="decimal" defaultValue={r.mode === "percent" ? String(r.percent) : (r.cents / 100).toFixed(2)} className="input" required />
                </label>
                <p className="text-sm text-muted sm:pb-2">Now: {r.mode === "percent" && r.percent === 100 ? "the full one-day price" : mutzeLabel(r).replace("Mutze Shabbes price (", "").replace(/\)$/, "")}; {mutzeExample(r)}.</p>
              </fieldset>
            );
          })}
          <label className="flex items-start gap-2" data-phone-mutze-regular>
            <input type="checkbox" name="phoneMutzeRegularWeeks" defaultChecked={Boolean(settings.phoneMutzeRegularWeeks)} disabled={!PHONE_MUTZE_REGULAR_WORDING_APPROVED} className="mt-1" />
            <span><b>Phone offers Mutze Shabbes on regular weeks.</b> Off: the phone keeps its own rule, as today. On: the phone would offer Mutze Shabbes every Saturday night (never on a Yom Tov night) at the regular-weeks price above, with the same delivery after Shabbes and Sunday 9:00 AM pickup as Chanukah. {PHONE_MUTZE_REGULAR_WORDING_APPROVED ? null : <b className="text-coral">It cannot be turned on yet: the phone lines for regular weeks wait for Abraham&rsquo;s approval.</b>}</span>
          </label>
          <button className="btn-dark w-fit">Save Mutze Shabbes price</button>
        </form>
      </section>
    </div>
  );
}
