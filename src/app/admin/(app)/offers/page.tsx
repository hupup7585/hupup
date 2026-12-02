import { trustedMsg } from "@/lib/url-message";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { MUTZE_PERIODS, MUTZE_PERIOD_LABEL, MUTZE_PRICE_KEY, PHONE_MUTZE_REGULAR_WORDING_APPROVED, mutzeExample, mutzeLabel, parseMutzeRule } from "@/lib/mutze-price";
import { ownOfferCommandAction, saveHolidayRentalsAction, saveMutzePriceAction, saveOfferNumbersAction, saveOffersAction, saveOffersIntroAction, saveOwnOfferAction, undoOffersAction } from "./actions";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import Link from "next/link";
import { asc } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { CATEGORY_KINDS, CATEGORY_KIND_LABEL } from "@/lib/item-types";
import { NEEDS_CLAUDE, OFFERS_PAGE_KEYS, describeOffer, parseOffers, type CustomOffer } from "@/lib/custom-offers";
import { canUndoPage } from "@/lib/page-undo";
import Segmented from "@/components/Segmented";

/** Offers (Owner only): its own page in the side menu, under Catalog (Abraham, Nov 17, 2026). */
export default async function OffersPage({ searchParams }: { searchParams: Promise<{ ok?: string; oks?: string }> }) {
  await requireOwner();
  const sp = await searchParams;
  const settings = await getSettings();
  const own = parseOffers(settings.customOffers);
  const cats = await db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories).orderBy(asc(schema.categories.name));
  const catName = (id: number) => cats.find((c) => c.id === id)?.name ?? `Category ${id} (removed)`;
  const kindLabel = (k: string) => CATEGORY_KIND_LABEL[k as keyof typeof CATEGORY_KIND_LABEL] ?? k;
  const canUndo = await canUndoPage(OFFERS_PAGE_KEYS);
  const cur = settings as Record<string, unknown>;
  return (
    <div className="w-full">
      <h1 className="text-2xl font-black sm:text-3xl">Offers</h1>
      <p className="mb-5 mt-1 text-muted" data-offers-intro>{String(settings.offersIntro || "").trim() || "Turn each offer on or off here. Customers only get the offers that are on."}</p>
      {trustedMsg(sp.ok, sp.oks) && <p className="mb-4 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]">{trustedMsg(sp.ok, sp.oks)}</p>}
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
      {/* New plan item 49: the Owner's own offers, built from blocks */}
      <section className="card mb-5 p-5" data-own-offers>
        <h2 className="text-xl font-black">Your Own Offers</h2>
        <p className="mb-3 mt-1 text-sm text-muted">Build an offer from blocks: which items, which days or dates, how much off (percent, dollars or times the price), every item or only every Nth one, and a minimum order. The list order is the priority: on a tie the higher one wins. An offer the blocks can&rsquo;t say is saved as &ldquo;{NEEDS_CLAUDE}&rdquo; and does not apply until Claude connects it. Offers never apply in Chanukah and Chol Hamoed weeks while that switch is on. The offer&rsquo;s name shows on the order, receipt and invoice.</p>
        {own.length === 0 ? <p className="text-sm text-muted" data-own-offers-empty>No offers of your own yet. Prices are exactly as before.</p> : (
          <ol className="grid gap-3">
            {own.map((o, i) => (
              <li key={o.id} className="rounded-xl border border-line p-3" data-own-offer={o.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <b>{i + 1}. {o.name}</b>
                  <span className={`rounded-full px-2 text-xs font-bold ${o.needsClaude ? "bg-coral/15 text-coral" : o.on ? "bg-mint/15 text-[#13895C]" : "bg-line text-muted"}`}>{o.needsClaude ? NEEDS_CLAUDE : o.on ? "On" : "Off"}</span>
                </div>
                <p className="mt-1 text-sm text-muted">{describeOffer(o, kindLabel, catName)}</p>
                <div className="mt-2 flex flex-wrap gap-2 text-sm">
                  {(["toggle", "combine", "up", "down"] as const).map((cmd) => (
                    <form key={cmd} action={ownOfferCommandAction}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="cmd" value={cmd} />
                      <button className="rounded-lg border border-line px-2 py-1 font-semibold" disabled={(cmd === "up" && i === 0) || (cmd === "down" && i === own.length - 1)}>{cmd === "toggle" ? (o.on ? "Turn Off" : "Turn On") : cmd === "combine" ? (o.combine ? "Combine: Yes" : "Combine: No") : cmd === "up" ? "Move Up" : "Move Down"}</button>
                    </form>
                  ))}
                  <form action={ownOfferCommandAction}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="cmd" value="remove" /><ConfirmSubmit message={`Remove ${o.name}? Undo the last change brings it back.`} className="rounded-lg border border-line px-2 py-1 font-semibold text-coral">Remove</ConfirmSubmit></form>
                </div>
                <details className="mt-2"><summary className="cursor-pointer text-sm font-semibold text-navy">Edit</summary><OfferForm o={o} cats={cats} kindLabel={kindLabel} /></details>
              </li>
            ))}
          </ol>
        )}
        <details className="mt-4" data-add-offer><summary className="cursor-pointer font-semibold text-navy">Add an Offer</summary><OfferForm cats={cats} kindLabel={kindLabel} /></details>
      </section>
      <section className="mb-5" data-offers-undo>
        <form action={undoOffersAction}><ConfirmSubmit message="Undo the last change on this page? What was there before it comes back now. Press again later to step back further." className={`font-semibold underline ${canUndo ? "text-navy" : "text-muted"}`}>Undo the Last Change</ConfirmSubmit></form>
        <p className="text-xs text-muted">Every change here is saved in <Link href="/admin/activity" className="underline">Activity</Link>.</p>
      </section>
      {/* The intro line above, editable (Abraham, Nov 26, 2026) */}
      <details className="mb-5" data-offers-intro-edit>
        <summary className="cursor-pointer text-sm font-semibold text-navy">Edit the Line at the Top of This Page</summary>
        <form action={saveOffersIntroAction} className="mt-2 grid gap-2">
          <textarea name="offersIntro" rows={2} maxLength={500} defaultValue={String(settings.offersIntro)} className="input" />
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
          <label className="block"><span className="label">Mutze Shabbos Alone, Days Charged</span><input name="holidayMutzeAloneDays" type="number" step="0.5" min={0.5} max={3} defaultValue={String(settings.holidayMutzeAloneDays)} className="input" /></label>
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

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The add / edit form for one offer (item 49). */
function OfferForm({ o, cats, kindLabel }: { o?: CustomOffer; cats: { id: number; name: string }[]; kindLabel: (k: string) => string }) {
  const value = o ? (o.type === "dollar" ? (o.value / 100).toFixed(2) : String(o.value || "")) : "";
  return (
    <form action={saveOwnOfferAction} className="mt-2 grid gap-3 sm:grid-cols-2" data-offer-form>
      {o && <input type="hidden" name="id" value={o.id} />}
      <label className="block sm:col-span-2"><span className="label">Name (Shown on the Order and Receipt)</span><input name="name" required maxLength={80} defaultValue={o?.name ?? ""} className="input" /></label>
      <label className="block"><span className="label">How Much</span>
        <select name="type" defaultValue={o?.type ?? "percent"} className="input"><option value="percent">Percent Off</option><option value="dollar">Dollars Off</option><option value="multiplier">Times the Price</option></select>
      </label>
      <label className="block"><span className="label">Amount</span><input name="value" inputMode="decimal" defaultValue={value} className="input" /><span className="text-xs text-muted">Percent: 1 to 100. Dollars: like 10.00. Times the price: like 0.8 (20% less) or 1.5.</span></label>
      <label className="block"><span className="label">Every Nth Item Only</span><input name="setNumber" inputMode="numeric" defaultValue={o?.setNumber ? String(o.setNumber) : ""} className="input" /><span className="text-xs text-muted">Blank = every matching item. 3 = only every 3rd item.</span></label>
      <label className="block"><span className="label">Minimum Order (Rentals, Dollars)</span><input name="minOrder" inputMode="decimal" defaultValue={o?.minOrderCents ? (o.minOrderCents / 100).toFixed(2) : ""} className="input" /><span className="text-xs text-muted">Blank = no minimum.</span></label>
      <fieldset className="sm:col-span-2"><legend className="label">Items (None Ticked = Every Rental Item)</legend>
        <div className="flex flex-wrap gap-3 text-sm">
          {CATEGORY_KINDS.map((k) => <label key={k} className="flex items-center gap-1"><input type="checkbox" name="kinds" value={k} defaultChecked={o?.kinds.includes(k)} /> {kindLabel(k)}</label>)}
          {cats.map((c) => <label key={c.id} className="flex items-center gap-1"><input type="checkbox" name="categoryIds" value={c.id} defaultChecked={o?.categoryIds.includes(c.id)} /> {c.name}</label>)}
        </div>
      </fieldset>
      <fieldset className="sm:col-span-2"><legend className="label">Days of the Booking (None Ticked = Any Day)</legend>
        <div className="flex flex-wrap gap-3 text-sm">{DAYS.map((d, i) => <label key={d} className="flex items-center gap-1"><input type="checkbox" name="weekdays" value={i} defaultChecked={o?.weekdays.includes(i)} /> {d}</label>)}</div>
      </fieldset>
      <label className="block"><span className="label">Start Date (Optional)</span><input name="start" type="date" defaultValue={o?.start ?? ""} className="input" /></label>
      <label className="block"><span className="label">End Date (Optional)</span><input name="end" type="date" defaultValue={o?.end ?? ""} className="input" /></label>
      <label className="block"><span className="label">Combine with Other Discounts</span>
        <select name="combine" defaultValue={o?.combine ? "yes" : "no"} className="input"><option value="no">No: The Bigger Saving Wins</option><option value="yes">Yes: Adds on Top</option></select>
      </label>
      <label className="flex items-center gap-2 self-end"><input type="checkbox" name="on" defaultChecked={o ? o.on : false} /> <span className="font-semibold">On</span></label>
      <label className="block sm:col-span-2"><span className="label">The Blocks Can&rsquo;t Say It? Describe It Here</span><textarea name="needsClaude" rows={2} maxLength={500} defaultValue={o?.needsClaude ?? ""} className="input" /><span className="text-xs text-muted">Filled in: saved as &ldquo;Needs Claude to connect&rdquo; and it does not apply until Claude connects it.</span></label>
      <div className="sm:col-span-2"><button className="btn-dark w-fit">{o ? "Save Offer" : "Add Offer"}</button></div>
    </form>
  );
}
