import { trustedMsg } from "@/lib/url-message";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { MUTZE_DAYS_APPROVED, MUTZE_DAYS_USES, MUTZE_DAYS_USE_LABEL, MUTZE_PERIODS, MUTZE_PERIOD_LABEL, MUTZE_PRICE_KEY, PHONE_MUTZE_REGULAR_WORDING_APPROVED, mutzeExample, mutzeLabel, parseMutzeRule } from "@/lib/mutze-price";
import { thuSunRepriceAction, ownOfferCommandAction, saveHolidayRentalsAction, saveMutzePriceAction, saveOfferNumbersAction, saveOffersAction, saveOffersIntroAction, saveOfferWordsDraftAction, saveOwnOfferAction, undoOffersAction } from "./actions";
import { OFFER_NOTES } from "@/lib/offers";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { NEEDS_CLAUDE, OFFERS_PAGE_KEYS, parseOfferWordsDraft, parseOffers } from "@/lib/custom-offers";
import OfferList from "./OfferList";
import { canUndoPage } from "@/lib/page-undo";
import Segmented from "@/components/Segmented";
import { orderNumber } from "@/lib/order-number";

/** Offers (Owner only): its own page in the side menu, under Catalog (Abraham, Nov 17, 2026). */
export default async function OffersPage({ searchParams }: { searchParams: Promise<{ ok?: string; oks?: string }> }) {
  await requireOwner("/admin/offers");
  const sp = await searchParams;
  const settings = await getSettings();
  const own = parseOffers(settings.customOffers);
  const cats = await db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories).orderBy(asc(schema.categories.name));
  const canUndo = await canUndoPage(OFFERS_PAGE_KEYS);
  const cur = settings as Record<string, unknown>;
  // Pricing audit PA-12 (c) and PA-08 (b): Admin-only notes, each off until the Owner picks it (All settings)
  const { paChoice, paddlePriceWarning, offerWordsFromNumber } = await import("@/lib/pa-options");
  const boats = cur.paddlePriceMismatchWarn === true ? (await db.select({ name: schema.products.name, priceCents: schema.products.priceCents, cat: schema.categories.name }).from(schema.products).innerJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId)).where(eq(schema.products.active, true))).filter((b) => /paddle/i.test(b.cat)) : [];
  const paddleWarn = paddlePriceWarning(boats, cur);
  const wordsFromNumber = paChoice("offerWordsOnNumberChange", cur) === "fromNumber" ? offerWordsFromNumber(cur) : null;
  return (
    <div className="w-full">
      <h1 className="text-2xl font-black sm:text-3xl">Offers</h1>
      <p className="mb-5 mt-1 text-muted" data-offers-intro>{String(settings.offersIntro || "").trim() || "Turn each offer on or off here. Customers only get the offers that are on."}</p>
      {trustedMsg(sp.ok, sp.oks) && <p className="mb-4 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]">{trustedMsg(sp.ok, sp.oks)}</p>}
      {paddleWarn && <p className="mb-4 rounded-xl bg-coral/15 p-3 font-semibold text-coral" data-paddle-price-warning>{paddleWarn}</p>}
      {await (async () => {
        // Payments decision Y18 alternative (MONEY, Owner only, off to start): list, then a confirmed reprice
        if (cur.thuSunRepriceOn !== true) return null;
        const rows = await (await import("@/lib/thu-sun-reprice")).thuSunRepricePreview();
        const money = (c: number) => `$${(c / 100).toFixed(2)}`;
        return (
          <section className="card mb-6 p-5" data-thu-sun-reprice>
            <h2 className="mb-1 text-lg font-bold">Reprice Unpaid Thursday to Sunday Bookings</h2>
            {rows.length === 0 ? (
              <p className="text-sm text-muted">Nothing to reprice (shown only while the Thursday to Sunday offer is off, for bookings with nothing paid).</p>
            ) : (
              <form action={thuSunRepriceAction} className="grid gap-2">
                {rows.map((r) => (
                  <label key={r.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="id" value={r.id} defaultChecked /> Order number {orderNumber(r.id)}, {r.eventDate}: rentals {money(r.rentalsNowCents)} to {money(r.rentalsAfterCents)}</label>
                ))}
                <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="confirm" value="yes" /> I confirm: reprice the ticked bookings (nothing is charged or refunded)</label>
                <div><button className="btn-dark">Reprice</button></div>
              </form>
            )}
          </section>
        );
      })()}
      {wordsFromNumber && (
        <p className="mb-4 rounded-xl bg-sky/10 p-3 text-sm" data-offer-words-from-number>
          Draft words from the numbers (Admin only, not shown to customers until Abraham approves): &ldquo;{wordsFromNumber.thuSun}&rdquo; and &ldquo;{wordsFromNumber.fourthSunday}&rdquo;.
        </p>
      )}
      <section className="card mb-5 p-5" data-offers>
        <form action={saveOffersAction} className="grid gap-2">
          <div className="flex items-start gap-2"><Segmented name="laserThirdSetHalfOn" defaultOn={settings.laserThirdSetHalfOn !== false} ariaLabel="Laser tag: every third set half price" /> <span><b>Laser tag: every third set half price.</b> On: every 3rd full set (maze with guns) is half price, and every 3rd extra gun set is half price, counted apart. It adds together with the other offers (Abraham, Nov 26, 2026): the half price is in the set price, and an offer such as Thursday to Sunday is worked out on top. Off: no third-set discount, and the phone does not offer the third gun set at half price.</span></div>
          <div className="flex items-start gap-2"><Segmented name="offerThuSunOn" defaultOn={Boolean(settings.offerThuSunOn)} ariaLabel="Thursday to Sunday: 1.5 times the rental" /> <span><b>Thursday to Sunday: 1.5 times the rental.</b> One booking, delivered Thursday, picked up Monday (New booking shows the choice on a Thursday).</span></div>
          <div className="flex items-start gap-2"><Segmented name="offerFourthSundayOn" defaultOn={Boolean(settings.offerFourthSundayOn)} ariaLabel="4th Sunday free" /> <span><b>4th Sunday free.</b> After 3 Sundays in a row, the 4th Sunday&rsquo;s rental is free (the cheapest item). Delivery on the 4th Sunday is the same as any day (one charge per order, Delivery settings; Abraham, Nov 27, 2026: not doubled). Thursday to Sunday bookings don&rsquo;t count as Sundays.</span></div>
          <button className="btn-dark mt-1 w-fit">Save Offers</button>
        </form>
      </section>
      {/* New plan item 49 (Abraham, Dec 2, 2026): every number of the current offers */}
      <section className="card mb-5 p-5" data-offer-numbers>
        <h2 className="text-xl font-black">Numbers of These Offers</h2>
        <p className="mb-3 mt-1 text-sm text-muted">Each box shows the number used now. A blank box keeps it. Changes apply to new bookings; an order that is changed later is priced again with the numbers set then.</p>
        <form action={saveOfferNumbersAction} className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="label">Thursday to Sunday: Times the Rental</span><input name="thuSunTimes" inputMode="decimal" defaultValue={String(cur.thuSunTimes ?? "1.5")} className="input" /><span className="text-xs text-muted">A Thursday to Sunday booking costs this many times the day price (1 to 3; now {String(cur.thuSunTimes ?? "1.5")}). The phone line and the order note still say &ldquo;one and a half&rdquo;: new words wait for Abraham&rsquo;s OK.</span></label>
          <label className="block"><span className="label">Free Sunday: After This Many Sundays in a Row</span><input name="fourthSundayAfter" inputMode="numeric" defaultValue={String(cur.fourthSundayAfter ?? "3")} className="input" /><span className="text-xs text-muted">After this many Sundays in a row booked and paid, the next Sunday&rsquo;s rental is free (1 to 10; 3 = the 4th Sunday). The offer&rsquo;s name and phone line still say &ldquo;4th Sunday&rdquo;.</span></label>
          <label className="block"><span className="label">Laser Tag: Every Nth Pack Is Discounted</span><input name="laserPackEvery" inputMode="numeric" defaultValue={String(cur.laserPackEvery ?? "3")} className="input" /><span className="text-xs text-muted">Every this-many-th gun pack on a booking is discounted (2 to 20; 3 = the 3rd, 6th, 9th).</span></label>
          <label className="block"><span className="label">Laser Tag: Percent off That Pack</span><input name="laserPackPercent" inputMode="decimal" defaultValue={String(cur.laserPackPercent ?? "50")} className="input" /><span className="text-xs text-muted">How much that pack is discounted (1 to 100; 50 = half price).</span></label>
          <p className="text-sm text-muted sm:col-span-2">Whether these three combine with other discounts is set on <Link href="/admin/owner-settings/discount-combine" className="font-semibold text-navy underline">Discount Combining</Link>. They are price rules worked out in a fixed order, so they keep their place; turning one off keeps its numbers.</p>
          <div className="sm:col-span-2"><button className="btn-dark w-fit">Save Numbers</button></div>
        </form>
      </section>
      {/* Question 49 parked for Abraham: draft words for when the numbers above change (not used until approved) */}
      <section id="offer-words" className="card mb-5 p-5" data-offer-words-draft>
        <h2 className="text-xl font-black">Words for These Offers (Draft)</h2>
        <p className="mb-3 mt-1 text-sm text-muted">If you change the numbers above, the order note and the offer name still say today&rsquo;s words. Write the new words here as a draft. Customers keep seeing today&rsquo;s words until Abraham approves; then {NEEDS_CLAUDE.toLowerCase()} (the words are matched on receipts). Spoken lines are on <Link href="/admin/phone/prompts" className="font-semibold text-navy underline">Hotline Prompts</Link>.</p>
        {(() => {
          const d = parseOfferWordsDraft(cur.offerWordsDraft, { thuSunNote: OFFER_NOTES.thuSun, fourthSundayName: OFFER_NOTES.fourthSunday });
          return (
            <form action={saveOfferWordsDraftAction} className="grid gap-3 sm:grid-cols-2">
              <label className="block"><span className="label">Thursday to Sunday Order Note (Draft)</span><input name="thuSunNote" maxLength={120} defaultValue={d.thuSunNote} className="input" /><span className="text-xs text-muted">In use now: &ldquo;{OFFER_NOTES.thuSun}&rdquo;</span></label>
              <label className="block"><span className="label">Free Sunday Offer Name (Draft)</span><input name="fourthSundayName" maxLength={120} defaultValue={d.fourthSundayName} className="input" /><span className="text-xs text-muted">In use now: &ldquo;{OFFER_NOTES.fourthSunday}&rdquo;</span></label>
              <div className="sm:col-span-2"><button className="btn-dark w-fit">Save Draft</button></div>
            </form>
          );
        })()}
      </section>
      {/* New plan item 49: the Owner's own offers, built from blocks */}
      <section className="card mb-5 p-5" data-own-offers>
        <h2 className="text-xl font-black">Your Own Offers</h2>
        <p className="mb-3 mt-1 text-sm text-muted">Build an offer from blocks: which items, which days or dates, how much off (percent, dollars or times the price), every item or only every Nth one, and a minimum order. The list order is the priority: on a tie the higher one wins. An offer the blocks can&rsquo;t say is saved as &ldquo;{NEEDS_CLAUDE}&rdquo; and does not apply until Claude connects it. Offers never apply in Chanukah and Chol Hamoed weeks while that switch is on. The offer&rsquo;s name shows on the order, receipt and invoice.</p>
        <OfferList entries={own} cats={cats} saveAction={saveOwnOfferAction} commandAction={ownOfferCommandAction} noun="offer" emptyText="No offers of your own yet. Prices are exactly as before." />
      </section>
      <section className="mb-5" data-offers-undo>
        <form action={undoOffersAction}><ConfirmSubmit message="Undo the last change on this page? What was there before it comes back now. Press again later to step back further." className={`font-semibold underline ${canUndo ? "text-navy" : "text-muted"}`}>Undo the Last Change</ConfirmSubmit></form>
        <p className="text-xs text-muted">Every change here is saved in <Link href="/admin/activity" className="underline">Activity</Link>.</p>
      </section>
      {/* The intro line above, editable (Abraham, Nov 26, 2026) */}
      <details className="mb-5" data-offers-intro-edit>
        <summary className="cursor-pointer text-sm font-semibold text-navy">Edit the Line at the Top of This Page</summary>
        <form action={saveOffersIntroAction} className="mt-2 grid gap-2">
          <textarea aria-label="Line at the Top of This Page" name="offersIntro" rows={2} maxLength={500} defaultValue={String(settings.offersIntro)} className="input" />
          <button className="btn-dark w-fit">Save the Line</button>
        </form>
      </details>
      {/* Chanukah and Chol Hamoed rentals (Abraham, Nov 18, 2026, approved) */}
      <section className="card mb-5 p-5" data-holiday-rentals>
        <h2 className="text-xl font-black">Chanukah and Chol Hamoed Rentals</h2>
        <p className="mb-3 mt-1 text-sm text-muted">One price per booking day, picked up the next morning. A Friday rental is one full day, picked up after Shabbos. We are closed on Shabbos all year. Mutze Shabbos bookings start once their phone lines are approved.</p>
        <form action={saveHolidayRentalsAction} className="grid gap-3 sm:grid-cols-2">
          <div className="flex items-start gap-2"><Segmented name="holidayPerDayChanukah" defaultOn={settings.holidayPerDayChanukah !== false} ariaLabel="Per-day pricing during Chanukah" /> <span><b>Per-day pricing during Chanukah</b></span></div>
          <div className="flex items-start gap-2"><Segmented name="holidayPerDayCholHamoed" defaultOn={settings.holidayPerDayCholHamoed !== false} ariaLabel="Per-day pricing during Chol Hamoed" /> <span><b>Per-day pricing during Chol Hamoed</b></span></div>
          <div className="flex items-start gap-2 sm:col-span-2"><Segmented name="holidayNoPromos" defaultOn={settings.holidayNoPromos !== false} ariaLabel="No promos, discounts or offers during Chanukah and Chol Hamoed" /> <span><b>No promos, discounts or offers</b> during Chanukah and Chol Hamoed</span></div>
          <label className="block"><span className="label">Friday Pickup: Minutes After Shabbos Ends</span><input name="holidayPickupAfterShabbesMin" type="number" min={0} max={300} defaultValue={String(settings.holidayPickupAfterShabbesMin)} className="input" /></label>
          <label className="block"><span className="label">Mutze Shabbos delivery: minutes after zman Rabbeinu Tam (the same time on the phone, the order page, the delivery list and texts)</span><input name="staffMutzeDeliveryAfterMin" type="number" min={0} max={360} defaultValue={String(settings.staffMutzeDeliveryAfterMin ?? 150)} className="input" /></label>
          {/* Abraham, Dec 1, 2026, 4:54 PM ET: a summer delivery after midnight (e.g. 12:15 AM) stays under the Saturday's Mutze Shabbos */}
          <label className="block"><span className="label">Mutze Shabbos After Midnight: Belongs to Saturday Until</span><input name="mutzeNightCutoff" type="time" defaultValue={String(settings.mutzeNightCutoff ?? "06:00")} className="input" data-mutze-night-cutoff /></label>
          <label className="block"><span className="label">Sunday Pickup Time (After Mutze Shabbos)</span><input name="holidaySundayPickup" type="time" defaultValue={String(settings.holidaySundayPickup)} className="input" /></label>
          <label className="block"><span className="label">Friday Plus Mutze Shabbos, Days Charged</span><input name="holidayFridayMutzeDays" type="number" step="0.5" min={1} max={3} defaultValue={String(settings.holidayFridayMutzeDays)} className="input" /></label>
          <label className="block" data-mutze-alone-days>
            <span className="label">Mutze Shabbos Alone, Days Charged{String(settings.mutzeAloneDaysUse) === "retired" ? " (Retired)" : String(settings.mutzeAloneDaysUse ?? "off") === "off" ? " (Not Used)" : ""}</span>
            <input name="holidayMutzeAloneDays" type="number" step="0.5" min={0.5} max={3} defaultValue={String(settings.holidayMutzeAloneDays)} className="input" />
          </label>
          {/* Books bug 2 (parked Dec 2, 2026): how the days box is used; a draft until Abraham answers and approves the receipt line */}
          <label className="block" data-mutze-days-use>
            <span className="label">Mutze Shabbos Alone: How the Days Are Used</span>
            <select name="mutzeAloneDaysUse" defaultValue={String(settings.mutzeAloneDaysUse ?? "off")} className="input">
              {MUTZE_DAYS_USES.map((u) => <option key={u} value={u}>{MUTZE_DAYS_USE_LABEL[u]}</option>)}
            </select>
            <span className="mt-1 block text-xs text-muted">Starts at &ldquo;Not used (as today)&rdquo;.{MUTZE_DAYS_APPROVED ? " Applies to new bookings." : " Draft: saved here, but no price changes until Abraham approves how the days are used and the line on the receipt."}</span>
          </label>
          <div className="sm:col-span-2"><button className="btn-dark w-fit">Save</button></div>
        </form>
      </section>
      {/* Mutze Shabbes price (Abraham, Nov 28, 2026, 10:38 PM): mutzePriceChanukah, mutzePriceCholHamoed, mutzePriceRegular; and the phone's regular-weeks switch (10:40 PM) */}
      <section className="card mb-5 p-5" data-mutze-price>
        <h2 className="text-xl font-black">Mutze Shabbos Price</h2>
        <p className="mb-3 mt-1 text-sm text-muted">
          A Mutze Shabbos booking is delivered on Mutze Shabbos, after Shabbos ends, and picked up Sunday morning. Its price is worked out from each item&rsquo;s one-day price, with its own choice for Chanukah, Chol Hamoed and regular weeks. <b>Percent</b>: a whole percent from 1 to 200 of the one-day price (100 = the full one-day price, 75 = 25 percent off). <b>Minus</b>: the one-day price minus a dollar amount (minus $20.00 on a $100.00 item = $80.00), never below $0.00. The same price is used on New booking, the cart, payment links, invoices, receipts and Bookkeeping, and the receipt and invoice show a line naming it, for example &ldquo;Mutze Shabbos price (75% of one-day price)&rdquo;. Not changed here: Friday plus Mutze Shabbos (its days setting above) and a booking kept past Sunday morning. Changes apply to new bookings; orders already made keep their price.
        </p>
        <form action={saveMutzePriceAction} className="grid gap-4">
          {MUTZE_PERIODS.map((p) => {
            const r = parseMutzeRule((settings as Record<string, unknown>)[MUTZE_PRICE_KEY[p]]);
            return (
              <fieldset key={p} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-[10rem_1fr_10rem] sm:items-end" data-mutze-period={p}>
                <legend className="px-1 font-bold">{MUTZE_PERIOD_LABEL[p]}</legend>
                <label className="block"><span className="label">How It Is Priced</span>
                  <select name={`${p}Mode`} defaultValue={r.mode} className="input"><option value="percent">Percent of One-Day Price</option><option value="minus">One-Day Price Minus</option></select>
                </label>
                <label className="block"><span className="label">Percent (1 to 200) or Dollars to Take Off</span>
                  <input name={`${p}Value`} inputMode="decimal" defaultValue={r.mode === "percent" ? String(r.percent) : (r.cents / 100).toFixed(2)} className="input" required />
                </label>
                <p className="text-sm text-muted sm:pb-2">Now: {r.mode === "percent" && r.percent === 100 ? "the full one-day price" : mutzeLabel(r).replace(/^Mutze Shabb[eo]s price \(/, "").replace(/\)$/, "")}; {mutzeExample(r)}.</p>
              </fieldset>
            );
          })}
          <div className="flex items-start gap-2" data-phone-mutze-regular>
            <Segmented name="phoneMutzeRegularWeeks" defaultOn={Boolean(settings.phoneMutzeRegularWeeks)} disabled={!PHONE_MUTZE_REGULAR_WORDING_APPROVED} ariaLabel="Phone offers Mutze Shabbos on regular weeks" />
            <span><b>Phone offers Mutze Shabbos on regular weeks.</b> Off: the phone keeps its own rule, as today. On: the phone would offer Mutze Shabbos every Mutze Shabbos (never on a Yom Tov night) at the regular-weeks price above, with the same delivery after Shabbos and Sunday 9:00 AM pickup as Chanukah. {PHONE_MUTZE_REGULAR_WORDING_APPROVED ? null : <b className="text-coral">It cannot be turned on yet: the phone lines for regular weeks wait for Abraham&rsquo;s approval.</b>}</span>
          </div>
          <button className="btn-dark w-fit">Save Mutze Shabbos Price</button>
        </form>
      </section>
    </div>
  );
}

