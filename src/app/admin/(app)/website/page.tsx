import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { websitePreview, type WebsitePreview } from "@/lib/website-preview";
import type { SiteWords } from "@/lib/site-words";

export const metadata = { title: "Website preview | Hup Up Attractions" };
export const dynamic = "force-dynamic";

type Part = { label: string; live: string; draft: string };
function parts(l: SiteWords, d: SiteWords): { section: string; items: Part[] }[] {
  return [
    {
      section: "Top of the home page",
      items: [
        { label: "Big heading (slogan)", live: l.slogan, draft: d.slogan },
        { label: "Line under the slogan", live: l.intro, draft: d.intro },
        { label: "Delivery line in the Call to book card", live: l.heroDelivery, draft: d.heroDelivery },
      ],
    },
    { section: "Why Choose Hup Up Attractions", items: [{ label: "The list", live: l.why.join("\n"), draft: d.why.join("\n") }] },
    {
      section: "How It Works",
      items: [
        ...l.steps.map((s, i) => ({ label: `${s[0]}`, live: `${s[1]}: ${s[2]}`, draft: `${d.steps[i][1]}: ${d.steps[i][2]}` })),
        { label: "Delivery sentence under the steps", live: l.howItWorksDelivery, draft: d.howItWorksDelivery },
      ],
    },
    { section: "Service Area", items: [{ label: "Delivery note in the Kiryas Joel box", live: l.serviceAreaDeliveryNote, draft: d.serviceAreaDeliveryNote }] },
    {
      section: "Yellow call band",
      items: [
        { label: "Heading", live: l.finalCtaTitle, draft: d.finalCtaTitle },
        { label: "Sentence", live: l.finalCtaText, draft: d.finalCtaText },
      ],
    },
    { section: "Our Hours", items: [{ label: "Box beside the hours", live: l.hoursNote, draft: d.hoursNote }] },
  ];
}

const Changed = () => <span className="ml-2 rounded-full bg-[#FFF8E1] px-2 text-xs font-bold text-[#5C4600]">Changed in a draft</span>;

function Side({ live, draft }: { live: string; draft: string }) {
  const changed = live !== draft;
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="rounded-lg border border-line bg-white p-3" data-live>
        <div className="text-xs font-bold uppercase text-muted">Live now</div>
        <div className="mt-1 whitespace-pre-line">{live}</div>
      </div>
      <div className={`rounded-lg border p-3 ${changed ? "border-[#E0B100] bg-[#FFFBEA]" : "border-line bg-white"}`} data-draft>
        <div className="text-xs font-bold uppercase text-muted">After the drafts are published{changed && <Changed />}</div>
        <div className="mt-1 whitespace-pre-line">{draft}</div>
      </div>
    </div>
  );
}

/**
 * Website preview (Admin handoff, website Phase W5, Nov 27, 2026), Owner only: the website's words, each page's Google
 * listing and the website switches as live now, beside how they will be when the open drafts in All settings are
 * published. It only reads; nothing is saved, published or shown to visitors.
 */
export default async function WebsitePreviewPage() {
  await requireOwner();
  const p: WebsitePreview = await websitePreview();
  return (
    <div className="w-full" data-website-preview>
      <h1 className="text-2xl font-black sm:text-3xl">Website preview</h1>
      <p className="mb-4 mt-1 text-muted">
        The website as it is now, beside how it will be once the drafts you saved in All settings are published. This page only shows: nothing here is saved,
        published or seen by visitors. To change words, choose Change; publishing customer words needs your &ldquo;I approve these exact words&rdquo;.
      </p>
      <p className="mb-6 font-semibold" data-draft-count>
        {p.draftCount === 0 ? "No website drafts are waiting: both sides are the same." : `${p.draftCount} website ${p.draftCount === 1 ? "draft is" : "drafts are"} waiting to be published.`}
      </p>

      <h2 className="mb-2 text-xl font-bold">Home page words</h2>
      <div className="grid gap-4">
        {parts(p.words.live, p.words.draft).map((s) => (
          <section key={s.section} className="card p-4" data-preview-section>
            <h3 className="font-bold">{s.section}</h3>
            <div className="mt-2 grid gap-3">
              {s.items.map((it) => (
                <div key={it.label}>
                  <div className="mb-1 text-sm font-semibold">{it.label}</div>
                  <Side live={it.live} draft={it.draft} />
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      <h2 className="mb-2 mt-8 text-xl font-bold">How each page shows in Google</h2>
      <div className="grid gap-4">
        {p.seo.map((s) => (
          <section key={s.page} className="card p-4" data-preview-seo={s.page}>
            <h3 className="font-bold">
              {s.name} <span className="font-normal text-muted">({s.path})</span>
              {(s.live.title !== s.draft.title || s.live.description !== s.draft.description) && <Changed />}
            </h3>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {(["live", "draft"] as const).map((side) => (
                <div key={side} className="rounded-lg border border-line bg-white p-3">
                  <div className="text-xs font-bold uppercase text-muted">{side === "live" ? "Live now" : "After the drafts are published"}</div>
                  <div className="mt-1 text-xs text-[#202124]">hupupattractions.com{s.path === "/" ? "" : s.path}</div>
                  <div className="text-lg text-[#1a0dab]">{s[side].title}</div>
                  <div className="text-sm text-[#4d5156]">{s[side].description}</div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      <h2 className="mb-2 mt-8 text-xl font-bold">Website switches</h2>
      <section className="card p-4" data-preview-switches>
        <div className="mb-1 text-sm font-semibold">Home page catalog card (Email me / Text me the catalog)</div>
        <Side live={p.switches.live.cardOn ? "On" : "Off"} draft={p.switches.draft.cardOn ? "On" : "Off"} />
        <div className="mb-1 mt-3 text-sm font-semibold">Most catalog sends from one internet address in 24 hours</div>
        <Side live={p.switches.live.perDay} draft={p.switches.draft.perDay} />
      </section>

      <h2 className="mb-2 mt-8 text-xl font-bold">Every website setting</h2>
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left">
              <th className="p-2">Setting</th>
              <th className="p-2">Draft waiting</th>
              <th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {p.rows.map((r) => (
              <tr key={r.key} className="border-t border-line" data-preview-row={r.key}>
                <td className="p-2">
                  <div className="font-semibold">{r.label}</div>
                  <div className="text-xs text-muted">{r.group}</div>
                </td>
                <td className="p-2">{r.draft === null ? "No" : <span className="font-semibold text-[#5C4600]">Yes{r.draftBy ? `: ${r.draftBy}` : ""}</span>}</td>
                <td className="p-2">
                  <Link className="font-semibold text-navy underline" href={{ pathname: "/admin/config", query: { q: r.key } }}>
                    Change
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
