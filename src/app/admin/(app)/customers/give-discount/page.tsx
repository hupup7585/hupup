import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { trustedMsg } from "@/lib/url-message";
import { secretaryDiscountMax } from "@/lib/y-options";
import { giveSecretaryDiscountAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Give a Discount · Hup Up Attractions", robots: { index: false } };

/**
 * Payments decision Y6 alternative: a Secretary may give a customer a percent off up to the Owner's limit (All settings,
 * secretaryDiscountMaxPercent). 0 to start: only the Owner gives discounts (Discounts page), and this page says so.
 */
export default async function GiveDiscountPage({ searchParams }: { searchParams: Promise<{ m?: string; ms?: string }> }) {
  await requireStaff(["owner", "secretary"]);
  const { m: rawM, ms } = await searchParams;
  const m = trustedMsg(rawM, ms);
  const max = secretaryDiscountMax((await getSettings()) as unknown as Record<string, unknown>);
  return (
    <div className="w-full" data-give-discount>
      <h1 className="text-2xl font-black sm:text-3xl">Give a Discount</h1>
      {m && <p className="my-4 rounded-xl bg-bg p-3 text-sm font-semibold" role="status">{m}</p>}
      {max === 0 ? (
        <p className="mt-2 text-muted">Only the Owner gives discounts (Discounts page).</p>
      ) : (
        <form action={giveSecretaryDiscountAction} className="card mt-4 grid gap-3 p-5 sm:grid-cols-2">
          <p className="text-sm text-muted sm:col-span-2">A Secretary may give a customer up to {max} percent off the rentals. It is saved in Activity with your name; only the Owner can turn it off.</p>
          <label className="block"><span className="label">Customer Phone</span><input name="phone" type="tel" inputMode="tel" className="input" required /></label>
          <label className="block"><span className="label">Percent Off (up to {max})</span><input name="value" inputMode="decimal" className="input" required /></label>
          <label className="block"><span className="label">End Date (Optional)</span><input name="endsOn" type="date" className="input" /></label>
          <label className="block"><span className="label">Note (Admin Only)</span><input name="note" maxLength={200} className="input" /></label>
          <div className="sm:col-span-2"><button className="btn-dark">Save Discount</button></div>
        </form>
      )}
    </div>
  );
}
