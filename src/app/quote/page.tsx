import { notFound } from "next/navigation";
import { getSiteContent } from "@/lib/site-content";
import { getSettings } from "@/lib/settings";
import { landingItems } from "@/lib/seo-landing";
import { titleCase } from "@/lib/title-case";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";
import { sendQuoteRequest } from "./actions";

export const dynamic = "force-dynamic";
// Ideas list Website #7 (siteQuoteFormOn, Off)
export const metadata = { title: "Request a Price · Hup Up Attractions", description: null, robots: { index: false, follow: true } };

/** Ideas list Website #7: a price request for a bigger event; goes to Admin > Inquiries. Off: not found, as today. */
export default async function QuotePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  const W = await import("@/lib/web-ideas-3");
  const w = W.quoteWords(s);
  if (!w) notFound();
  const X = await import("@/lib/web-ideas-4");
  const refer = X.referWords(s); // #11 (siteReferralOn, Off)
  const loyal = X.loyalWords(s);
  const coupon = X.couponWords(s); // #10 (siteCouponFieldOn + couponsOn, Off) // #12 (siteLoyaltyOn + siteLoyaltyLineOn, Off)
  const sp = await searchParams;
  const picked = (Array.isArray(sp.i) ? sp.i : sp.i ? [sp.i] : []).map(String);
  const m = typeof sp.m === "string" ? sp.m : null;
  const items = await landingItems();
  const c = await getSiteContent();
  const field = "mt-1 block w-full rounded-xl border border-hu-deep/20 px-3 py-2 font-normal";
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-2xl px-4 py-12 sm:px-6" data-quote>
        <h1 className="text-4xl font-extrabold">{titleCase(w.heading)}</h1>
        {sp.done ? (
          <p className="mt-6 text-lg font-bold" role="status" data-quote-done>{w.done}</p>
        ) : (
          <form action={sendQuoteRequest} className="mt-4">
            <p className="text-lg">{w.intro}</p>
            {refer && <p className="mt-2" data-referral-line>{refer.line}</p>}
            {loyal && <p className="mt-2" data-loyalty-line>{loyal.line}</p>}
            {m && <p className="mt-4 rounded-xl bg-red-50 p-3 text-red-800" role="alert">{m === "error" || m === "limit" ? w.error : m}</p>}
            <fieldset className="mt-6">
              <legend className="font-bold">{titleCase(w.items)}</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {items.map((i) => <label key={i.slug} className="flex items-center gap-2"><input type="checkbox" name="i" value={i.slug} defaultChecked={picked.includes(i.slug)} /> {i.name}</label>)}
              </div>
            </fieldset>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="block font-bold">{titleCase(w.guests)}<input name="guests" inputMode="numeric" maxLength={20} className={field} /></label>
              <label className="block font-bold">{titleCase(w.budget)}<input name="budget" maxLength={40} className={field} /></label>
              <label className="block font-bold">{titleCase(w.date)}<input name="eventDate" type="date" className={field} /></label>
              <label className="block font-bold">{titleCase(w.town)}<input name="town" maxLength={60} className={field} /></label>
              <label className="block font-bold">{titleCase(w.name)}<input name="name" required maxLength={80} autoComplete="name" className={field} /></label>
              <label className="block font-bold">{titleCase(w.phone)}<input name="phone" type="tel" required maxLength={20} autoComplete="tel" className={field} /></label>
              <label className="block font-bold sm:col-span-2">{titleCase(w.email)}<input name="email" type="email" maxLength={120} autoComplete="email" className={field} /></label>
              {coupon && <label className="block font-bold sm:col-span-2">{titleCase(coupon.field)}<input name="coupon" maxLength={30} autoCapitalize="characters" className={field} /></label>}
              {refer && <label className="block font-bold sm:col-span-2">{titleCase(refer.field)}<input name="referral" maxLength={20} autoCapitalize="characters" className={field} /></label>}
              <label className="block font-bold sm:col-span-2">{titleCase(w.message)}<textarea name="message" rows={4} maxLength={1500} className={field} /></label>
            </div>
            <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
            <button type="submit" className="mt-6 rounded-full bg-hu-deep px-6 py-3 font-bold text-white">{titleCase(w.send)}</button>
          </form>
        )}
      </main>
      <SiteFooter c={c} />
    </div>
  );
}
