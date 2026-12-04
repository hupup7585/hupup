import { notFound } from "next/navigation";
import { firstParams } from "@/lib/filter-params";
import { PUBLIC_PHONE_DISPLAY } from "@/lib/config";
import { buyGiftCardAction } from "./actions";

export const dynamic = "force-dynamic";
// W3 (Dec 4, 2026): shown only while siteGiftCardsOn is on; not in the sitemap and not indexed until Abraham turns it on
export const metadata = { title: "Gift Cards · Hup Up Attractions", description: null, robots: { index: false, follow: false } };

/** W3: buy a gift card. Off (siteGiftCardsOn) or no amounts: not found, as today. */
export default async function GiftCardsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { m, thanks } = firstParams(await searchParams);
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const G = await import("@/lib/gift-card-sale");
  const w = G.giftWords(s);
  if (!w) notFound();
  const r = G.giftSaleRules(s);
  const notReady = w.notReady.replace("{phone}", PUBLIC_PHONE_DISPLAY);
  const field = "mt-1 block w-full rounded border px-3 py-2 font-normal";
  return (
    <main className="min-h-screen bg-bg px-4 py-8" data-gift-cards>
      <div className="mx-auto max-w-xl rounded-2xl bg-white p-6">
        <h1 className="text-2xl font-bold">{w.heading}</h1>
        {thanks ? (
          <p className="mt-3" role="status" data-gift-thanks>{w.thanks}</p>
        ) : (
          <form action={buyGiftCardAction} className="mt-3">
            <p>{w.intro}</p>
            {m && <p className="mt-3 rounded-lg bg-red-50 p-3 text-red-800" role="alert">{m === "not-ready" ? notReady : m}</p>}
            <fieldset className="mt-4">
              <legend className="text-sm font-semibold">{w.amount}</legend>
              <div className="mt-1 flex flex-wrap gap-3">
                {r.amounts.map((c, i) => (
                  <label key={c} className="flex items-center gap-1"><input type="radio" name="amount" value={c} required defaultChecked={i === 0} /> {G.usd(c)}</label>
                ))}
                {r.custom && <label className="flex items-center gap-1"><input type="radio" name="amount" value="other" required defaultChecked={!r.amounts.length} /> {w.other}</label>}
              </div>
              {r.custom && <input name="other" inputMode="numeric" aria-label={w.other} placeholder={`${G.usd(r.min)} to ${G.usd(r.max)}`} className={field} />}
            </fieldset>
            <label className="mt-4 block text-sm font-semibold">{w.buyer}<input name="buyerName" required minLength={2} maxLength={80} autoComplete="name" className={field} /></label>
            <label className="mt-3 block text-sm font-semibold">{w.email}<input name="email" type="email" maxLength={120} autoComplete="email" className={field} /></label>
            <label className="mt-3 block text-sm font-semibold">{w.phone}<input name="phone" type="tel" maxLength={20} autoComplete="tel" className={field} /></label>
            {r.sendBy === "buyer" && (
              <label className="mt-3 block text-sm font-semibold">{w.sendBy}
                <select name="sendBy" className={field} defaultValue="email"><option value="email">{w.email}</option><option value="text">{w.phone}</option><option value="both">{`${w.email} + ${w.phone}`}</option></select>
              </label>
            )}
            {r.forSomeone && (
              <>
                <label className="mt-3 block text-sm font-semibold">{w.forName}<input name="toName" maxLength={80} className={field} /></label>
                <label className="mt-3 block text-sm font-semibold">{w.message}<textarea name="message" maxLength={200} rows={2} className={field} /></label>
              </>
            )}
            <button type="submit" className="mt-5 rounded-xl bg-navy px-6 py-3 font-bold text-white">{w.pay}</button>
          </form>
        )}
      </div>
    </main>
  );
}
