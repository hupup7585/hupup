import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { getSiteContent } from "@/lib/site-content";
import { getSettings } from "@/lib/settings";
import { titleCase } from "@/lib/title-case";
import { PUBLIC_PHONE_DISPLAY } from "@/lib/config";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";

export const dynamic = "force-dynamic";
// Ideas list Website #15 (siteOrderLookupOn, Off; needs Abraham's approval): never indexed
export const metadata = { title: "Check My Order · Hup Up Attractions", description: null, robots: { index: false, follow: false } };

/** Ideas list Website #15: an order's status and date from its number and phone; nothing else shown. Off: not found. */
export default async function OrderStatusPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  const W = await import("@/lib/web-ideas-3");
  const w = W.lookupWords(s);
  if (!w) notFound();
  const sp = await searchParams;
  const n = typeof sp.n === "string" ? sp.n.slice(0, 20) : "";
  const p = typeof sp.p === "string" ? sp.p.slice(0, 20) : "";
  let result: Awaited<ReturnType<typeof W.lookupOrder>> = null;
  let msg: string | null = null;
  if (n || p) {
    const h = await headers();
    const ip = (h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || null;
    if (!W.lookupAllowed(ip)) msg = w.tooMany.replace("{phone}", PUBLIC_PHONE_DISPLAY);
    else {
      result = await W.lookupOrder(n, p).catch(() => null);
      if (!result) msg = w.notFound.replace("{phone}", PUBLIC_PHONE_DISPLAY);
    }
  }
  const { spokenLongDate } = await import("@/lib/dates");
  const c = await getSiteContent();
  const field = "mt-1 block w-full rounded-xl border border-hu-deep/20 px-3 py-2 font-normal";
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-md px-4 py-12 sm:px-6" data-order-status>
        <h1 className="text-4xl font-extrabold">{titleCase(w.heading)}</h1>
        <p className="mt-4">{w.intro}</p>
        <form method="get" className="mt-6 grid gap-4">
          <label className="block font-bold">{titleCase(w.number)}<input name="n" required maxLength={20} defaultValue={n} inputMode="numeric" className={field} /></label>
          <label className="block font-bold">{titleCase(w.phone)}<input name="p" type="tel" required maxLength={20} defaultValue={p} autoComplete="tel" className={field} /></label>
          <button type="submit" className="rounded-full bg-hu-deep px-6 py-3 font-bold text-white">{titleCase(w.button)}</button>
        </form>
        {msg && <p className="mt-6" role="status" data-order-status-message>{msg}</p>}
        {result && (
          <dl className="mt-6 grid grid-cols-2 gap-2 rounded-2xl border border-hu-deep/10 bg-white p-5" role="status" data-order-status-result={result.status}>
            <dt className="font-bold">{titleCase(w.status)}</dt><dd>{w[result.status]}</dd>
            <dt className="font-bold">{titleCase(w.date)}</dt><dd>{spokenLongDate(result.eventDate)}</dd>
          </dl>
        )}
      </main>
      <SiteFooter c={c} />
    </div>
  );
}
