import { trustedMsg } from "@/lib/url-message";
import { desc } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import { discountNote } from "@/lib/customer-discounts";
import { addDiscountAction, discountRuleCommandAction, saveDiscountRuleAction, savePhoneSaysDiscountAction, turnOffDiscountAction, turnOnDiscountAction, undoDiscountRulesAction, undoPhoneSaysDiscountAction } from "./actions";
import Segmented from "@/components/Segmented";
import { asc } from "drizzle-orm";
import Link from "next/link";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import OfferList from "../offers/OfferList";
import { DISCOUNTS_PAGE_KEYS, parseOffers } from "@/lib/custom-offers";
import { getSettings } from "@/lib/settings";
import { canUndoPage } from "@/lib/page-undo";

export const dynamic = "force-dynamic";
export const metadata = { title: "Discounts · Hup Up Attractions", robots: { index: false } };

/**
 * Customer discounts (Abraham, Nov 17-18, 2026): Owner only. By phone number, dollars or percent off the rentals,
 * before tax; stays until turned off, with an optional end date; never combined with an offer (the bigger saving).
 */
export default async function DiscountsPage({ searchParams }: { searchParams: Promise<{ m?: string; ms?: string }> }) {
  await requireOwner("/admin/discounts");
  const { m: rawM, ms } = await searchParams;
  const m = trustedMsg(rawM, ms);
  const rows = await db.select().from(schema.customerDiscounts).orderBy(desc(schema.customerDiscounts.id)).limit(200);
  const on = rows.filter((r) => r.active);
  const off = rows.filter((r) => !r.active);
  const rules = parseOffers((await getSettings()).discountRules);
  const cats = await db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories).orderBy(asc(schema.categories.name));
  const canUndo = await canUndoPage(DISCOUNTS_PAGE_KEYS);
  const label = (r: (typeof rows)[number]) => discountNote({ kind: r.kind, amount_cents: r.amountCents, percent: r.percent }).replace("Customer discount: ", "");
  return (
    <div className="w-full" data-discounts>
      <h1 className="text-2xl font-black sm:text-3xl">Discounts</h1>
      <p className="mb-5 mt-1 text-muted">
        A discount for one customer, by phone number. It comes off the rentals before sales tax, on every booking until you turn it off (or until the end date). It is never
        combined with an offer: the one that saves the customer more applies. On the phone, box 156 tells the customer the discount before payment: the total, the discount and the new total (the switch below). On the website, the discount shows on the order and on the receipt.
      </p>
      {m && <p className="mb-4 rounded-xl bg-bg p-3 text-sm font-semibold" role="status">{m}</p>}
      <section id="phone-says" className="card mb-6 p-5" data-phone-says-discount>
        <h2 className="mb-1 text-lg font-bold">Say the Discount on the Phone (Box 156)</h2>
        <form action={savePhoneSaysDiscountAction} className="flex flex-wrap items-center gap-3">
          <Segmented name="phoneSaysDiscount" defaultOn={(await getSettings()).phoneSaysDiscount !== false} ariaLabel="Say the discount on the phone" />
          <span className="text-sm text-muted">On (as today): a caller with a discount hears box 156 before paying. Off: the phone says only the total with the discount.</span>
          <button className="btn-dark">Save</button>
        </form>
        <form action={undoPhoneSaysDiscountAction} className="mt-3"><ConfirmSubmit message="Undo the last change here? Press again later to step back further." className="text-sm font-semibold text-navy underline">Undo the Last Change</ConfirmSubmit></form>
      </section>
      <form action={addDiscountAction} className="card mb-6 grid gap-3 p-5 sm:grid-cols-2">
        <h2 className="text-xl font-black sm:col-span-2">Add a Discount</h2>
        <label className="block"><span className="label">Customer Phone</span><input name="phone" type="tel" inputMode="tel" className="input" placeholder="845-415-7585" required /></label>
        <div className="grid grid-cols-[auto_1fr] gap-2">
          <label className="block"><span className="label">Type</span>
            <select name="kind" className="input" defaultValue="amount"><option value="amount">Dollars Off</option><option value="percent">Percent Off</option></select>
          </label>
          <label className="block"><span className="label">Amount</span><input name="value" inputMode="decimal" className="input" placeholder="25 or 10" required /></label>
        </div>
        <label className="block"><span className="label">End Date (Optional, the Last Day It Counts)</span><input name="endsOn" type="date" className="input" /></label>
        <label className="block"><span className="label">Note (Admin Only)</span><input name="note" maxLength={200} className="input" placeholder="e.g. school, regular customer" /></label>
        <div className="sm:col-span-2"><button className="btn-dark">Save Discount</button></div>
      </form>
      <section className="card p-5">
        <h2 className="mb-3 text-xl font-black">On Now</h2>
        {on.length === 0 && <p className="text-sm text-muted">No discounts on.</p>}
        {on.map((r) => (
          <form key={r.id} action={turnOffDiscountAction} className="mb-2 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-bg p-3">
            <input type="hidden" name="id" value={r.id} />
            <span>
              <b>{formatPhone(r.phone)}</b>: {label(r)}
              <span className="block text-sm text-muted">{r.endsOn ? `Until ${r.endsOn}` : "No end date"}{r.note ? ` · ${r.note}` : ""}</span>
            </span>
            <button className="btn-ghost">Turn Off</button>
          </form>
        ))}
        {off.length > 0 && (
          <details className="mt-4">
            <summary className="cursor-pointer text-sm font-semibold text-muted">Turned off ({off.length})</summary>
            {off.map((r) => (
              <form key={r.id} action={turnOnDiscountAction} className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
                <input type="hidden" name="id" value={r.id} />
                <span>{formatPhone(r.phone)}: {label(r)}{r.note ? ` · ${r.note}` : ""}</span>
                <button className="font-semibold text-navy underline">Turn Back On</button>
              </form>
            ))}
          </details>
        )}
      </section>
      {/* New plan item 50 (Abraham, Dec 2, 2026): discounts that are not for one phone number */}
      <section className="card mt-6 p-5" data-discount-rules>
        <h2 className="text-xl font-black">Discounts for Groups and Everyone</h2>
        <p className="mb-3 mt-1 text-sm text-muted">For everyone (on chosen items, a whole category, days or a date range), a customer&rsquo;s first booking, or a school or organization (by its phone numbers). Each has a minimum order, On/Off, a place in the list (on a tie the higher one wins) and whether it adds on top of other discounts. A coupon code is saved and waits as &ldquo;Needs Claude to connect&rdquo; until there is a box where the customer types it. The discount&rsquo;s name shows on the order, receipt and invoice.</p>
        <OfferList entries={rules} cats={cats} saveAction={saveDiscountRuleAction} commandAction={discountRuleCommandAction} noun="discount" emptyText="No group discounts yet. Prices are exactly as before." withWho />
        <form action={undoDiscountRulesAction} className="mt-4"><ConfirmSubmit message="Undo the last change to this list? What was there before it comes back now. Press again later to step back further." className={`font-semibold underline ${canUndo ? "text-navy" : "text-muted"}`}>Undo the Last Change</ConfirmSubmit></form>
        <p className="text-xs text-muted">Every change here is saved in <Link href="/admin/activity" className="underline">Activity</Link>. A discount for one phone number is turned off and kept above; Turn Back On brings it back.</p>
      </section>
    </div>
  );
}
