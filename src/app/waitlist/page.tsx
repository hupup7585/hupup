import { notFound } from "next/navigation";
import { getSiteContent } from "@/lib/site-content";
import { getSettings } from "@/lib/settings";
import { landingItems } from "@/lib/seo-landing";
import { titleCase } from "@/lib/title-case";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";
import { joinWaitlistAction } from "./actions";

export const dynamic = "force-dynamic";
// Ideas list Website #13 (siteWaitlistOn, Off)
export const metadata = { title: "Join the Waitlist · Hup Up Attractions", description: null, robots: { index: false, follow: true } };

/** Ideas list Website #13: ask to be told if a booked rental frees up on a day. Off: not found, as today. */
export default async function WaitlistPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  const X = await import("@/lib/web-ideas-4");
  const w = X.waitlistWords(s);
  if (!w) notFound();
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? String(sp[k]) : "");
  const p = Number(one("p"));
  const d = /^\d{4}-\d{2}-\d{2}$/.test(one("d")) ? one("d") : "";
  const m = one("m");
  const items = await landingItems();
  const c = await getSiteContent();
  const field = "mt-1 block w-full rounded-xl border border-hu-deep/20 px-3 py-2 font-normal";
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-md px-4 py-12 sm:px-6" data-waitlist>
        <h1 className="text-4xl font-extrabold">{titleCase(w.heading)}</h1>
        {sp.done ? (
          <p className="mt-6 text-lg font-bold" role="status" data-waitlist-done>{w.done}</p>
        ) : (
          <form action={joinWaitlistAction} className="mt-4 grid gap-4">
            <p className="text-lg">{w.intro}</p>
            {m && <p className="rounded-xl bg-red-50 p-3 text-red-800" role="alert">{m === "free" ? w.free : w.error}</p>}
            <label className="block font-bold">{titleCase(w.item)}
              <select name="p" required defaultValue={Number.isInteger(p) && p > 0 ? String(p) : ""} className={field}>
                <option value="" disabled>{titleCase(w.item)}</option>
                {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </label>
            <label className="block font-bold">{titleCase(w.date)}<input name="date" type="date" required defaultValue={d} className={field} /></label>
            <label className="block font-bold">{titleCase(w.name)}<input name="name" required maxLength={80} autoComplete="name" className={field} /></label>
            <label className="block font-bold">{titleCase(w.phone)}<input name="phone" type="tel" required maxLength={20} autoComplete="tel" className={field} /></label>
            <label className="block font-bold">{titleCase(w.email)}<input name="email" type="email" maxLength={120} autoComplete="email" className={field} /></label>
            <label className="flex items-start gap-2"><input type="checkbox" name="consent" value="yes" className="mt-1" /> <span>{w.consent}</span></label>
            <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
            <button type="submit" className="rounded-full bg-hu-deep px-6 py-3 font-bold text-white">{titleCase(w.button)}</button>
          </form>
        )}
      </main>
      <SiteFooter c={c} />
    </div>
  );
}
