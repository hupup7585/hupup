import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { config } from "@/lib/config";
import { campaignLinksOn, listShortLinks, qrSvg, utmUrl, LINK_ERRORS } from "@/lib/campaign-links";
import { saveShortLinkAction, shortLinkOffAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Campaign Links · Hup Up Attractions" };

type SP = { path?: string; source?: string; medium?: string; campaign?: string; content?: string; err?: string; ok?: string };

/**
 * A539 (msg-other, Dec 3, 2026): campaign links with UTM tags, a QR code and short links. Owner only; behind the
 * switch campaignLinksOn (Off by default). Settings > Texts and emails turns it on.
 */
export default async function CampaignLinksPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireOwner("/admin/campaigns/links");
  const sp = await searchParams;
  const on = await campaignLinksOn();
  const err = sp.err === "off" ? "Campaign links are Off. Turn them on in Settings." : sp.err && sp.err in LINK_ERRORS ? LINK_ERRORS[sp.err as keyof typeof LINK_ERRORS] : null;
  const asked = !!(sp.path || sp.source || sp.medium || sp.campaign);
  const built = on && asked ? utmUrl({ path: sp.path ?? "", source: sp.source ?? "", medium: sp.medium ?? "", campaign: sp.campaign ?? "", content: sp.content }) : null;
  const url = built && "url" in built ? built.url : null;
  const qr = url ? await qrSvg(url) : null;
  const links = on ? await listShortLinks() : [];
  const site = config.siteUrl();
  const field = (name: keyof SP, label: string, hint: string) => (
    <label className="block text-sm font-semibold">
      {label}
      <input name={name} defaultValue={sp[name] ?? ""} className="input mt-1 w-full" placeholder={hint} />
    </label>
  );
  return (
    <div className="mx-auto max-w-3xl">
      <p className="mb-2 text-sm"><Link href="/admin/campaigns" className="underline">← Campaigns</Link></p>
      <h1 className="mb-1 text-2xl font-bold">Campaign Links</h1>
      <p className="mb-4 text-muted">A link to one of our pages with tags that show where a visit came from, a QR code to print, and a short link.</p>
      {!on && <div className="card mb-4 p-4" data-links-off>Campaign links are Off. The Owner can turn them on in Settings (Texts and emails).</div>}
      {err && <p className="mb-3 rounded-lg bg-coral/10 px-3 py-2 text-sm font-semibold text-coral-dark" role="alert">{err}</p>}
      {sp.ok && <p className="mb-3 rounded-lg bg-mint/20 px-3 py-2 text-sm font-semibold" role="status">Short link saved.</p>}
      {on && (
        <>
          <form method="get" className="card mb-4 grid gap-3 p-4 sm:grid-cols-2" data-utm-form>
            {field("path", "Page", "/rentals or /book")}
            {field("source", "Source", "flyer, whatsapp, email")}
            {field("medium", "Medium", "print, text, email")}
            {field("campaign", "Campaign", "purim-2027")}
            {field("content", "Content (Optional)", "front-page-ad")}
            <div className="flex items-end"><button className="btn-primary">Build Link</button></div>
          </form>
          {url && qr && (
            <div className="card mb-4 p-4" data-built-link>
              <p className="mb-2 break-all font-mono text-sm" data-utm-url>{url}</p>
              <div className="mb-3 w-48" data-qr dangerouslySetInnerHTML={{ __html: qr }} />
              <form action={saveShortLinkAction} className="flex flex-wrap items-end gap-2">
                {(["path", "source", "medium", "campaign", "content"] as const).map((k) => <input key={k} type="hidden" name={k} value={sp[k] ?? ""} />)}
                <label className="text-sm font-semibold">
                  Short Link: {site}/go/
                  <input name="code" className="input ml-1 w-40" placeholder="purim-flyer" />
                </label>
                <button className="btn-ghost">Save Short Link</button>
              </form>
            </div>
          )}
          <h2 className="mb-2 text-lg font-bold">Short Links</h2>
          <div className="card divide-y divide-line" data-short-links>
            {links.map((l) => (
              <div key={l.code} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                <span className="font-semibold">/go/{l.code}{l.off ? " (Off)" : ""}</span>
                <span className="min-w-0 flex-1 truncate text-muted">{l.url}</span>
                <form action={shortLinkOffAction}>
                  <input type="hidden" name="code" value={l.code} />
                  <input type="hidden" name="off" value={l.off ? "0" : "1"} />
                  <button className="text-sm font-semibold underline">{l.off ? "Turn On" : "Turn Off"}</button>
                </form>
              </div>
            ))}
            {!links.length && <p className="px-4 py-6 text-center text-muted">No short links yet.</p>}
          </div>
        </>
      )}
    </div>
  );
}
