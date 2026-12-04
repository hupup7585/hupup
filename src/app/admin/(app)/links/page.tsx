import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { config } from "@/lib/config";
import { trustedMsg } from "@/lib/url-message";
import { dualDateTime } from "@/lib/dual-date";
import { makeShortLinkAction, makeTrackingLinkAction } from "./actions";

export const metadata = { title: "Links · Admin" };
export const dynamic = "force-dynamic";

/** New plan A513 / A539 (Dec 3, 2026): our own short links and tracking links with square barcodes. Not found while both switches are Off. */
export default async function LinksPage({ searchParams }: { searchParams: Promise<{ lk?: string; lks?: string }> }) {
  await requireOwner("/admin/links");
  const L = await import("@/lib/links");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const shortOn = L.shortLinksOn(st);
  const trackOn = L.trackingLinksOn(st);
  if (!shortOn && !trackOn) notFound();
  const sp = await searchParams;
  const msg = trustedMsg(sp.lk, sp.lks);
  const site = config.siteUrl();
  const shorts = shortOn ? await L.shortLinks() : [];
  const tracks = trackOn ? await L.trackingLinks() : [];
  const svg = async (href: string) => await L.squareBarcodeSvg(href);
  return (
    <div className="w-full space-y-5">
      <h1 className="text-2xl font-black sm:text-3xl">Links</h1>
      {msg && <p className="card p-3 text-sm font-semibold" role="status">{msg}</p>}
      {shortOn && (
        <section className="card p-4 text-sm" data-short-links>
          <h2 className="text-lg font-extrabold">Short Links</h2>
          <p className="mb-3 text-muted">A short address on our own website that sends visitors on to the page you choose, on our website or an approved website. Clicks are counted. Free.</p>
          <form action={makeShortLinkAction} className="mb-4 flex flex-wrap items-end gap-2">
            <label className="block min-w-[18rem] flex-1"><span className="label">Full Address</span><input name="target" className="input" required placeholder={`${site}/rentals`} /></label>
            <label className="block"><span className="label">Name</span><input name="label" className="input" maxLength={80} placeholder="Spring flyer" /></label>
            <button className="btn-dark" type="submit">Make Short Link</button>
          </form>
          {shorts.length === 0 ? <p className="text-muted">No short links yet.</p> : (
            <ul className="space-y-3">
              {await Promise.all(shorts.map(async (r) => {
                const href = `${site}/l/${String(r.data.code)}`;
                return (
                  <li key={r.id} className="flex flex-wrap items-center gap-3" data-short-link={String(r.data.code)}>
                    <span className="h-20 w-20 shrink-0" dangerouslySetInnerHTML={{ __html: await svg(href) }} />
                    <span>
                      <b>{String(r.data.label || "Short link")}</b>: <a className="text-navy underline" href={href}>{href}</a>
                      <br />Goes to {String(r.data.target)} · {Number(r.data.clicks ?? 0)} click{Number(r.data.clicks ?? 0) === 1 ? "" : "s"} · {dualDateTime(r.createdAt)}
                    </span>
                  </li>
                );
              }))}
            </ul>
          )}
        </section>
      )}
      {trackOn && (
        <section className="card p-4 text-sm" data-tracking-links>
          <h2 className="text-lg font-extrabold">Tracking Links and Square Barcodes</h2>
          <p className="mb-3 text-muted">A link to a page on our website with tags that tell where a visitor came from (where it was shared, how, and which campaign), and a square barcode picture to print on flyers.</p>
          <form action={makeTrackingLinkAction} className="mb-4 grid gap-2 sm:grid-cols-2">
            <label className="block sm:col-span-2"><span className="label">Page on Our Website</span><input name="page" className="input" required defaultValue={`${site}/`} /></label>
            <label className="block"><span className="label">Where It Is Shared</span><input name="source" className="input" required placeholder="flyer" /></label>
            <label className="block"><span className="label">How It Is Shared</span><input name="medium" className="input" required placeholder="print" /></label>
            <label className="block"><span className="label">Campaign Name</span><input name="campaign" className="input" required placeholder="spring_2027" /></label>
            <label className="block"><span className="label">Which Version (Optional)</span><input name="content" className="input" placeholder="red_flyer" /></label>
            {shortOn && <label className="flex items-center gap-2"><input type="checkbox" name="short" value="1" /> Also Make a Short Link</label>}
            <button className="btn-dark sm:col-span-2" type="submit">Make Tracking Link</button>
          </form>
          {tracks.length === 0 ? <p className="text-muted">No tracking links yet.</p> : (
            <ul className="space-y-3">
              {await Promise.all(tracks.map(async (r) => {
                const href = r.data.short ? `${site}/l/${String(r.data.short)}` : String(r.data.href);
                const pic = await svg(href);
                return (
                  <li key={r.id} className="flex flex-wrap items-center gap-3" data-tracking-link={r.id}>
                    <span className="h-28 w-28 shrink-0" dangerouslySetInnerHTML={{ __html: pic }} />
                    <span className="break-all">
                      {String(r.data.href)}
                      {r.data.short ? <><br />Short link: {href}</> : null}
                      <br /><a className="text-navy underline" download={`barcode-${r.id}.svg`} href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(pic)}`}>Save the Barcode Picture</a> · {dualDateTime(r.createdAt)}
                    </span>
                  </li>
                );
              }))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
