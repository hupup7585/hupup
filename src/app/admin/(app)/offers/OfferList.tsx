import ConfirmSubmit from "@/components/ConfirmSubmit";
import Segmented from "@/components/Segmented";
import { CATEGORY_KINDS, CATEGORY_KIND_LABEL } from "@/lib/item-types";
import { NEEDS_CLAUDE, WHO, WHO_LABEL, describeOffer, type CustomOffer } from "@/lib/custom-offers";
import { formatPhone } from "@/lib/phone";

type Cat = { id: number; name: string };
type Action = (fd: FormData) => Promise<void>;
const kindLabel = (k: string) => CATEGORY_KIND_LABEL[k as keyof typeof CATEGORY_KIND_LABEL] ?? k;

/**
 * The list on Admin > Offers (item 49) and Admin > Discounts (item 50): each entry with On/Off, Combine, Move Up/Down,
 * Remove and Edit, then Add. `withWho` adds who gets it (everyone, first booking, a school or organization, a coupon).
 */
export default function OfferList({ entries, cats, saveAction, commandAction, noun, emptyText, withWho = false }: { entries: CustomOffer[]; cats: Cat[]; saveAction: Action; commandAction: Action; noun: string; emptyText: string; withWho?: boolean }) {
  const catName = (id: number) => cats.find((c) => c.id === id)?.name ?? `Category ${id} (removed)`;
  return (
    <>
        {entries.length === 0 ? <p className="text-sm text-muted" data-own-offers-empty>{emptyText}</p> : (
          <ol className="grid gap-3">
            {entries.map((o, i) => (
              <li key={o.id} className="rounded-xl border border-line p-3" data-own-offer={o.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <b>{i + 1}. {o.name}</b>
                  <span className={`rounded-full px-2 text-xs font-bold ${o.needsClaude ? "bg-coral/15 text-coral" : o.on ? "bg-mint/15 text-[#13895C]" : "bg-line text-muted"}`}>{o.needsClaude ? NEEDS_CLAUDE : o.on ? "On" : "Off"}</span>
                </div>
                <p className="mt-1 text-sm text-muted">{describeOffer(o, kindLabel, catName)}</p>
                <div className="mt-2 flex flex-wrap gap-2 text-sm">
                  {(["toggle", "combine", "up", "down"] as const).map((cmd) => (
                    <form key={cmd} action={commandAction}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="cmd" value={cmd} />
                      <button className="rounded-lg border border-line px-2 py-1 font-semibold" disabled={(cmd === "up" && i === 0) || (cmd === "down" && i === entries.length - 1)}>{cmd === "toggle" ? (o.on ? "Turn Off" : "Turn On") : cmd === "combine" ? (o.combine ? "Combine: Yes" : "Combine: No") : cmd === "up" ? "Move Up" : "Move Down"}</button>
                    </form>
                  ))}
                  <form action={commandAction}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="cmd" value="remove" /><ConfirmSubmit message={`Remove ${o.name}? Undo the last change brings it back.`} className="rounded-lg border border-line px-2 py-1 font-semibold text-coral">Remove</ConfirmSubmit></form>
                </div>
                <details className="mt-2"><summary className="cursor-pointer text-sm font-semibold text-navy">Edit</summary><OfferForm o={o} cats={cats} action={saveAction} withWho={withWho} /></details>
              </li>
            ))}
          </ol>
        )}
        <details className="mt-4" data-add-offer><summary className="cursor-pointer font-semibold text-navy">{noun === "offer" ? "Add an Offer" : "Add a Discount"}</summary><OfferForm cats={cats} action={saveAction} withWho={withWho} /></details>
    </>
  );
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The add / edit form for one offer (item 49). */
function OfferForm({ o, cats, action, withWho }: { o?: CustomOffer; cats: Cat[]; action: Action; withWho: boolean }) {
  const value = o ? (o.type === "dollar" ? (o.value / 100).toFixed(2) : String(o.value || "")) : "";
  return (
    <form action={action} className="mt-2 grid gap-3 sm:grid-cols-2" data-offer-form>
      {o && <input type="hidden" name="id" value={o.id} />}
      <label className="block sm:col-span-2"><span className="label">Name (Shown on the Order and Receipt)</span><input name="name" required maxLength={80} defaultValue={o?.name ?? ""} className="input" /></label>
      <label className="block"><span className="label">How Much</span>
        <select name="type" defaultValue={o?.type ?? "percent"} className="input"><option value="percent">Percent Off</option><option value="dollar">Dollars Off</option><option value="multiplier">Times the Price</option></select>
      </label>
      <label className="block"><span className="label">Amount</span><input name="value" inputMode="decimal" defaultValue={value} className="input" /><span className="text-xs text-muted">Percent: 1 to 100. Dollars: like 10.00. Times the price: like 0.8 (20% less) or 1.5.</span></label>
      <label className="block"><span className="label">Every Nth Item Only</span><input name="setNumber" inputMode="numeric" defaultValue={o?.setNumber ? String(o.setNumber) : ""} className="input" /><span className="text-xs text-muted">Blank = every matching item. 3 = only every 3rd item.</span></label>
      <label className="block"><span className="label">Minimum Order (Rentals, Dollars)</span><input name="minOrder" inputMode="decimal" defaultValue={o?.minOrderCents ? (o.minOrderCents / 100).toFixed(2) : ""} className="input" /><span className="text-xs text-muted">Blank = no minimum.</span></label>
      {withWho && (
        <>
          <label className="block"><span className="label">Who Gets It</span>
            <select name="who" defaultValue={o?.who ?? "everyone"} className="input">{WHO.map((w) => <option key={w} value={w}>{WHO_LABEL[w]}</option>)}</select>
          </label>
          <label className="block"><span className="label">Coupon Code (Coupon Only)</span><input name="code" maxLength={40} defaultValue={o?.code ?? ""} className="input" /><span className="text-xs text-muted">Saved as &ldquo;{NEEDS_CLAUDE}&rdquo; until there is a box where the customer types it.</span></label>
          <label className="block sm:col-span-2"><span className="label">Phone Numbers (School or Organization Only)</span><textarea name="phones" rows={2} defaultValue={(o?.phones ?? []).map(formatPhone).join("\n")} className="input" /><span className="text-xs text-muted">One per line. Bookings from these numbers get the discount.</span></label>
        </>
      )}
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
      <div className="flex items-center gap-2 self-end"><Segmented name="on" defaultOn={o ? o.on : false} ariaLabel="Offer on" /> <span className="font-semibold">On</span></div>
      <label className="block sm:col-span-2"><span className="label">The Blocks Can&rsquo;t Say It? Describe It Here</span><textarea name="needsClaude" rows={2} maxLength={500} defaultValue={o?.needsClaude ?? ""} className="input" /><span className="text-xs text-muted">Filled in: saved as &ldquo;Needs Claude to connect&rdquo; and it does not apply until Claude connects it.</span></label>
      <div className="sm:col-span-2"><button className="btn-dark w-fit">{o ? "Save Offer" : "Add Offer"}</button></div>
    </form>
  );
}
