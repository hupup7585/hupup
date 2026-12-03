import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { onlineBookingMode, onlineBookingQuote } from "@/lib/online-booking";
import { formatMoney } from "@/lib/money";
import { websiteHold } from "@/lib/website-hold";
import { isValidISO, todayISO } from "@/lib/dates";

export const metadata = { title: "Online Booking Preview | Hup Up Attractions" };
export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** W-07 phase 1: the Owner tries online booking. Nothing is saved, held or charged. */
export default async function OnlineBookingPreview({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireOwner("/admin/website/online-booking");
  if (me.role !== "owner") redirect("/admin");
  const s = await getSettings();
  if (onlineBookingMode(s as never) !== "preview") {
    return (
      <main className="mx-auto max-w-3xl p-4">
        <h1 className="text-2xl font-bold">Online Booking Preview</h1>
        <p className="mt-3">Online booking is off. To try it, set Online booking to preview at Admin &gt; Settings &gt; Website: switches.</p>
      </main>
    );
  }
  const sp = await searchParams;
  const date = isValidISO(one(sp.date)) ? one(sp.date) : "";
  const address = one(sp.address);
  const phone = one(sp.phone);
  const items: Record<string, number> = {};
  for (const [k, v] of Object.entries(sp)) if (/^q\d+$/.test(k)) items[k.slice(1)] = Number(one(v)) || 0;
  const pickup = one(sp.pickup) === "on"; // W25 (decided items)
  const pickupOn = (await import("@/lib/decided-alternatives")).pickupOptions((await (await import("@/lib/settings")).getSettings()) as never).on;
  const r = date ? await onlineBookingQuote({ date, items, address, phone, pickup: pickupOn && pickup }) : null;
  const q = r?.quote ?? null;
  return (
    <main className="mx-auto max-w-3xl p-4" data-online-booking-preview>
      <h1 className="text-2xl font-bold">Online Booking Preview</h1>
      <p className="mt-2 text-sm text-muted">Only you can see this page. Nothing here saves an order, holds an item or takes a payment.</p>
      <form method="get" className="mt-4 grid gap-3">
        <label className="grid gap-1">
          <span className="font-semibold">Event Date</span>
          <input type="date" name="date" defaultValue={date} min={todayISO()} required className="rounded border border-line p-2" />
        </label>
        {r?.day?.closed && <p data-closed>We are closed that day{r.day.reason ? ` (${r.day.reason})` : ""}. Pick another date.</p>}
        {r?.day && !r.day.closed && (
          <fieldset className="grid gap-2">
            <legend className="font-semibold">Items</legend>
            {r.day.items.map((i) => (
              <label key={i.id} className="flex items-center justify-between gap-3 rounded border border-line p-2" data-item={i.id}>
                <span>
                  {i.name} <span className="text-sm text-muted">({formatMoney(i.priceCents)}, {i.free} free)</span>
                </span>
                <input type="number" name={`q${i.id}`} min={0} max={i.free} disabled={i.free === 0} defaultValue={items[String(i.id)] || ""} className="w-20 rounded border border-line p-1" />
              </label>
            ))}
          </fieldset>
        )}
        <label className="grid gap-1">
          <span className="font-semibold">Delivery Address</span>
          <input name="address" defaultValue={address} className="rounded border border-line p-2" />
        </label>
        {pickupOn && (
          <label className="flex items-center gap-2" data-pickup-choice>
            <input type="checkbox" name="pickup" defaultChecked={pickup} /> Customer Pickup (No Delivery Charge)
          </label>
        )}
        {r && "pickup" in r && r.pickup && (r.pickup.ok ? <p data-pickup-ok>Pickup at {r.pickup.address}{r.pickup.times ? `, ${r.pickup.times}` : ""}.</p> : <p data-pickup-refused>{r.pickup.reason}</p>)}
        <label className="grid gap-1">
          <span className="font-semibold">Phone</span>
          <input name="phone" defaultValue={phone} className="rounded border border-line p-2" />
        </label>
        <button className="rounded bg-[#0B5FA5] px-4 py-2 font-bold text-white">{r?.day ? "Update the Total" : "Show the Items"}</button>
      </form>
      {q && (
        <section className="mt-6 rounded-lg border border-line p-4" data-quote>
          <h2 className="text-lg font-bold">Total</h2>
          <dl className="mt-2 grid grid-cols-2 gap-1">
            <dt>Items</dt><dd>{formatMoney(q.itemsCents)}</dd>
            {q.offerCents > 0 && (<><dt>{q.offerNote ?? "Offer"}</dt><dd>-{formatMoney(q.offerCents)}</dd></>)}
            <dt>Delivery</dt><dd>{q.deliveryCents == null ? "-" : formatMoney(q.deliveryCents)}</dd>
            <dt>Sales Tax</dt><dd>{q.taxCents == null ? "-" : formatMoney(q.taxCents)}</dd>
            <dt className="font-bold">Total</dt><dd className="font-bold" data-total>{q.totalCents == null ? "-" : formatMoney(q.totalCents)}</dd>
          </dl>
          {q.problem && <p className="mt-2 text-sm">{q.problem}</p>}
          <p className="mt-2 text-sm text-muted" data-hold>
            {(() => {
              const h = websiteHold(s as never);
              return `Once the website takes orders, these items would be held ${h.minutes} minutes ${h.startsAt === "continue" ? "from Continue to Secure Payment" : "from the order"} (Payments: Website orders hold).`;
            })()}
          </p>
        </section>
      )}
    </main>
  );
}
