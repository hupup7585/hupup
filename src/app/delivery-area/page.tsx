import { notFound } from "next/navigation";
import { getSiteContent } from "@/lib/site-content";
import { getSettings } from "@/lib/settings";
import { titleCase } from "@/lib/title-case";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";

export const dynamic = "force-dynamic";
// Ideas list Website #14 (siteZoneMapOn, Off)
export const metadata = { title: "Delivery Area · Hup Up Attractions", description: null, robots: { index: false, follow: true } };

/** Ideas list Website #14: the delivery area map and, optionally, fees by town. Off: not found, as today. One town is never shown (site rule). */
export default async function DeliveryAreaPage() {
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  const W = await import("@/lib/web-ideas-2");
  const w = W.zoneWords(s);
  if (!w) notFound();
  const embed = W.zoneEmbedUrl(s.deliveryMapUrl);
  const fees = W.townFees(s);
  const c = await getSiteContent();
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-4xl px-4 py-12 sm:px-6" data-delivery-area>
        <h1 className="text-4xl font-extrabold">{titleCase(w.heading)}</h1>
        <p className="mt-4 text-lg">{w.intro}</p>
        {embed && <iframe src={embed} title={titleCase(w.map)} loading="lazy" className="mt-6 aspect-[4/3] w-full rounded-2xl border-0" data-zone-map />}
        {fees.length > 0 && (
          <table className="mt-8 w-full text-left" data-zone-fees>
            <thead>
              <tr className="border-b border-hu-deep/20">
                <th scope="col" className="py-2">{titleCase(w.town)}</th>
                <th scope="col" className="py-2">{titleCase(w.fee)}</th>
              </tr>
            </thead>
            <tbody>
              {fees.map((f) => (
                <tr key={f.town} className="border-b border-hu-deep/10">
                  <td className="py-2">{f.town}</td>
                  <td className="py-2">{f.fee}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </main>
      <SiteFooter c={c} />
    </div>
  );
}
