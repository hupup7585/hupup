import Link from "next/link";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import Segmented from "@/components/Segmented";
import { getSettings } from "@/lib/settings";
import { savedAreas } from "@/lib/delivery-areas";
import { applyZoneList } from "@/lib/delivery-zone-list";
import { FEES_PAGE_KEYS, FEE_WHEN, feeStatus, isAutoFeesOn, FEE_WHEN_LABEL, describeFee, parseFees, parseTaxRates, promoCents, type AddedFee, BUILT_IN_ZONES, orphanTaxZones } from "@/lib/fees-tax";
import { canUndoPage } from "@/lib/page-undo";
import { feeCommandAction, saveFeeAction, savePromoPricesAction, saveZoneTaxAction, undoFeesAction } from "./fees-actions";

const dollars = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2));

/** New plan item 51 (Abraham, Dec 2, 2026): General settings > Fees and Tax (Owner only; the page checks it). */
export default async function FeesTaxSection({ message }: { message: string | null }) {
  const s = await getSettings();
  const promo = s as never;
  const rates = parseTaxRates(s.taxRatesByZone);
  const zones = applyZoneList(savedAreas(String(s.deliveryAreas ?? "")), (s as { deliveryZoneList?: unknown }).deliveryZoneList).map((a) => a.name); // payments audit: the zone list too, as quotes use it
  const zoneNames = [...new Set([...zones, ...BUILT_IN_ZONES, ...rates.map((r) => r.zone)])]; // payments audit: the built-in zones too
  const orphans = orphanTaxZones(rates, zones);
  const fees = parseFees(s.addedFees);
  const autoOn = isAutoFeesOn(s as unknown as Record<string, unknown>); // deep check A-22
  const canUndo = await canUndoPage(FEES_PAGE_KEYS);
  return (
    <section className="card mb-6 p-5" id="fees-tax" data-fees-tax>
      <h2 className="mb-1 text-lg font-extrabold">Fees and Tax</h2>
      {message && <p className="mb-3 rounded-xl bg-bg p-3 text-sm font-semibold" role="status">{message}</p>}

      <h3 className="mt-3 font-bold">Delivery Promo Price per Zone</h3>
      <p className="mb-2 text-sm text-muted">While the free delivery promo is on (its dates are in <Link href="/admin/delivery-settings" className="underline">Delivery Settings</Link>), delivery in each zone costs this. Blank &ldquo;anywhere else&rdquo; = the promo does not cover it. With the per-item delivery prices, only a $0.00 promo price changes the charge.</p>
      <form action={savePromoPricesAction} className="grid gap-3 sm:grid-cols-3" data-promo-prices>
        <label className="block"><span className="label">Kiryas Joel ($)</span><input name="deliveryPromoKjCents" inputMode="decimal" defaultValue={dollars(promoCents("local", promo))} className="input" /></label>
        <label className="block"><span className="label">Nearby Towns ($)</span><input name="deliveryPromoAreaCents" inputMode="decimal" defaultValue={dollars(promoCents("area", promo))} className="input" /></label>
        <label className="block"><span className="label">Anywhere Else ($)</span><input name="deliveryPromoOutsideCents" inputMode="decimal" defaultValue={dollars(promoCents("outside", promo))} className="input" /></label>
        <div className="sm:col-span-3"><button className="btn-dark w-fit">Save Promo Prices</button></div>
      </form>

      <h3 className="mt-5 font-bold">Sales Tax per Delivery Zone</h3>
      <p className="mb-2 text-sm text-muted">A zone on the delivery map can have its own rate (another county). A zone not listed uses the business-wide rate below ({s.salesTaxPercent}%). A blank percent removes the zone&rsquo;s own rate. Tax-exempt orders stay at 0.</p>
      {orphans.length > 0 && <p className="mb-2 rounded-xl bg-[#FFF8E1] p-2 text-sm font-semibold" data-zone-tax-orphan>No order gets these zones now (renamed or removed on the delivery map), so their rate is not used: {orphans.join(", ")}. Choose the new zone name or clear the percent.</p>}
      <form action={saveZoneTaxAction} className="grid gap-2" data-zone-tax>
        {[...rates, { zone: "", percent: "" }].map((r, i) => (
          <div key={i} className="grid grid-cols-[1fr_8rem] gap-2">
            <label className="block"><span className="label">Zone</span>
              <select name="zone" defaultValue={r.zone} className="input"><option value="">Choose a Zone</option>{zoneNames.map((z) => <option key={z} value={z}>{z}</option>)}</select>
            </label>
            <label className="block"><span className="label">Tax (%)</span><input name="percent" inputMode="decimal" defaultValue={r.percent} className="input" /></label>
          </div>
        ))}
        <button className="btn-dark w-fit">Save Tax Rates</button>
      </form>

      <h3 className="mt-5 font-bold">Added Fees</h3>
      <p className="mb-2 text-sm text-muted">Late pickup, setup, cancellation, holiday and any other fee: its amount, when it applies, taxed or not, and whether the phone says it. A fee &ldquo;{FEE_WHEN_LABEL.manual}&rdquo; that is on is listed under Added Fees in the order page&rsquo;s Add Service list, with its name, amount and taxed choice; staff pick it there, and nothing is charged by itself. &ldquo;{FEE_WHEN_LABEL.every_order}&rdquo; and &ldquo;{FEE_WHEN_LABEL.dates}&rdquo; fees are added to new bookings only while the switch Automatic Added Fees (All Settings, Payments) is on; it is {autoOn ? "on" : "off"} now. Saying a fee on the phone still waits for phone words Abraham approves.</p>
      {fees.length === 0 ? <p className="text-sm text-muted">No fees on the list yet.</p> : (
        <ol className="grid gap-2">
          {fees.map((f, i) => (
            <li key={f.id} className="rounded-xl border border-line p-3" data-added-fee={f.id}>
              <div className="flex flex-wrap items-center gap-2"><b>{i + 1}. {f.name}</b>{(() => { const st = feeStatus(f, autoOn ? true : String(s.addedFeesAutomatic)); return <span className={`rounded-full px-2 text-xs font-bold ${st.connected ? "bg-mint/15 text-[#13895C]" : "bg-coral/15 text-coral"}`} data-fee-status {...(st.connected ? { "data-fee-connected": true } : { "data-fee-pending": true })}>{st.label}</span>; })()}<span className="text-xs text-muted">{f.on ? "On" : "Off"}</span></div>
              <p className="mt-1 text-sm text-muted">{describeFee(f)}</p>
              <div className="mt-2 flex flex-wrap gap-2 text-sm">
                {(["toggle", "up", "down"] as const).map((cmd) => (
                  <form key={cmd} action={feeCommandAction}><input type="hidden" name="id" value={f.id} /><input type="hidden" name="cmd" value={cmd} />
                    <button className="rounded-lg border border-line px-2 py-1 font-semibold" disabled={(cmd === "up" && i === 0) || (cmd === "down" && i === fees.length - 1)}>{cmd === "toggle" ? (f.on ? "Turn Off" : "Turn On") : cmd === "up" ? "Move Up" : "Move Down"}</button>
                  </form>
                ))}
                <form action={feeCommandAction}><input type="hidden" name="id" value={f.id} /><input type="hidden" name="cmd" value="remove" /><ConfirmSubmit message={`Remove ${f.name}? Undo the last change brings it back.`} className="rounded-lg border border-line px-2 py-1 font-semibold text-coral">Remove</ConfirmSubmit></form>
              </div>
              <details className="mt-2"><summary className="cursor-pointer text-sm font-semibold text-navy">Edit</summary><FeeForm f={f} /></details>
            </li>
          ))}
        </ol>
      )}
      <details className="mt-3"><summary className="cursor-pointer font-semibold text-navy">Add a Fee</summary><FeeForm /></details>

      <form action={undoFeesAction} className="mt-5"><ConfirmSubmit message="Undo the last change in Fees and Tax? What was there before it comes back now. Press again later to step back further." className={`font-semibold underline ${canUndo ? "text-navy" : "text-muted"}`}>Undo the Last Change</ConfirmSubmit></form>
      <p className="text-xs text-muted">Every change here is saved in <Link href="/admin/activity" className="underline">Activity</Link>.</p>
    </section>
  );
}

function FeeForm({ f }: { f?: AddedFee }) {
  return (
    <form action={saveFeeAction} className="mt-2 grid gap-3 sm:grid-cols-2" data-fee-form>
      {f && <input type="hidden" name="id" value={f.id} />}
      <label className="block"><span className="label">Name</span><input name="name" required maxLength={80} defaultValue={f?.name ?? ""} className="input" /></label>
      <label className="block"><span className="label">Amount ($)</span><input name="amount" inputMode="decimal" required defaultValue={f ? (f.amountCents / 100).toFixed(2) : ""} className="input" /></label>
      <label className="block"><span className="label">When It Applies</span>
        <select name="when" defaultValue={f?.when ?? "manual"} className="input">{FEE_WHEN.map((w) => <option key={w} value={w}>{FEE_WHEN_LABEL[w]}</option>)}</select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block"><span className="label">From (Dates Only)</span><input name="start" type="date" defaultValue={f?.start ?? ""} className="input" /></label>
        <label className="block"><span className="label">To (Dates Only)</span><input name="end" type="date" defaultValue={f?.end ?? ""} className="input" /></label>
      </div>
      <label className="block"><span className="label">Taxed</span><select name="taxed" defaultValue={f && !f.taxed ? "no" : "yes"} className="input"><option value="yes">Yes</option><option value="no">No</option></select></label>
      <label className="block"><span className="label">Said on the Phone</span><select name="onPhone" defaultValue={f?.onPhone ? "yes" : "no"} className="input"><option value="no">No</option><option value="yes">Yes</option></select></label>
      <div className="flex items-center gap-2"><Segmented name="on" defaultOn={f ? f.on : false} ariaLabel="Fee on" /> <span className="font-semibold">On</span></div>
      <div className="sm:col-span-2"><button className="btn-dark w-fit">{f ? "Save Fee" : "Add Fee"}</button></div>
    </form>
  );
}
