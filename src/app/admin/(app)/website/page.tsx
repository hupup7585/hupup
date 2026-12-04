import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { websitePreview, type WebsitePreview } from "@/lib/website-preview";
import { websiteSections as parts } from "@/lib/website-preview-sections";
import { COLOR_LABELS, COLOR_NAMES, readability } from "@/lib/site-colors";
import { homeSectionName, homeSections } from "@/lib/home-sections";
import { MenuLinksControl, SectionsControl } from "./ListControls";
import { WEBSITE_LOCKS } from "@/lib/website-locks";
import { turnAllTermsOnAction } from "./terms-actions";
import { removePhotoAction, uploadLogoAction, uploadPhotoAction } from "./logo-actions";

export const metadata = { title: "Website preview | Hup Up Attractions" };
export const dynamic = "force-dynamic";

const Changed = () => <span className="ml-2 rounded-full bg-[#FFF8E1] px-2 text-xs font-bold text-[#5C4600]">Changed in a draft</span>;

function Side({ live, draft }: { live: string; draft: string }) {
  const changed = live !== draft;
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="rounded-lg border border-line bg-white p-3" data-live>
        <div className="text-xs font-bold text-muted">Live Now</div>
        <div className="mt-1 whitespace-pre-line">{live}</div>
      </div>
      <div className={`rounded-lg border p-3 ${changed ? "border-[#E0B100] bg-[#FFFBEA]" : "border-line bg-white"}`} data-draft>
        <div className="text-xs font-bold text-muted">After the Drafts Are Published{changed && <Changed />}</div>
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
export default async function WebsitePreviewPage({ searchParams }: { searchParams: Promise<{ logoOk?: string; logoErr?: string }> }) {
  const sp = (await searchParams) ?? {};
  await requireOwner("/admin/website");
  const p: WebsitePreview = await websitePreview();
  const settingsNow = (await (await import("@/lib/settings")).getSettings()) as Record<string, unknown>;
  const bookingPreview = (await import("@/lib/online-booking")).onlineBookingMode(settingsNow) === "preview";
  const siteCheckOn = (await import("@/lib/site-audit")).auditOn(settingsNow as unknown as Record<string, unknown>); // ideas #16 #17 (siteAuditOn, Off)
  const { termsScope, termsSwitchOn } = await import("@/lib/terms-scope");
  const termsSeparate = termsScope(settingsNow) === "separate";
  const { logoSource, uploadedLogo } = await import("@/lib/logo-upload");
  const logoMode = logoSource(settingsNow); // WB-51
  const logoNow = uploadedLogo(settingsNow);
  const photosNow = (await import("@/lib/logo-upload")).sitePhotos(settingsNow); // decided item W2
  const media = await import("@/lib/media-library"); // new plan P1-16 (off by default)
  const library = media.mediaLibraryOn(settingsNow) ? media.mediaLibrary(settingsNow) : null;
  const termsAllOn = (["website", "pay", "booking", "phone"] as const).every((c) => termsSwitchOn(c, settingsNow));
  return (
    <div className="w-full" data-website-preview>
      <h1 className="text-2xl font-black sm:text-3xl">Website Preview</h1>
      <p className="mb-4 mt-1 text-muted">
        The website as it is now, beside how it will be once the drafts you saved in All settings are published. This page only shows: nothing here is saved,
        published or seen by visitors. To change words, choose Change; publishing customer words needs your &ldquo;I approve these exact words&rdquo;.
      </p>
      <section id="site-photos" className="mb-4 rounded-lg border border-line bg-white p-3" data-site-photos-admin>
        <h2 className="font-bold">Website Photos</h2>
        <p className="text-sm text-muted">Shown on the home page only while Website photos is on (All Settings, Website: look). Off now: no photos, as decided. A PNG, JPG or WebP picture, at most 3 MB, with words saying what it shows.</p>
        <ul className="mt-2 grid gap-2">
          {photosNow.map((p) => (
            <li key={p.url} className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={p.alt} className="h-14 w-20 rounded object-cover" />
              <span className="text-sm">{p.alt}</span>
              <form action={removePhotoAction}><input type="hidden" name="url" value={p.url} /><button className="text-sm text-[#C83A2F] underline">Remove</button></form>
            </li>
          ))}
        </ul>
        <form action={uploadPhotoAction} className="mt-2 flex flex-wrap items-center gap-2">
          <input type="file" name="photo" accept="image/png,image/jpeg,image/webp" required />
          <input name="alt" required maxLength={150} placeholder="What the photo shows" className="rounded border border-line px-2 py-1" />
          {library && <input name="title" maxLength={80} placeholder="Title (optional)" className="rounded border border-line px-2 py-1" />}
          <button className="rounded border border-line px-3 py-1 font-semibold">Upload Photo</button>
        </form>
        {library && (
          <div className="mt-3" data-media-library>
            <h3 className="font-bold">Media Library</h3>
            <p className="text-sm text-muted">Every uploaded picture. Nothing is ever deleted: Remove takes a photo off the home page and it shows here as Archived, and any page that uses it still shows it.</p>
            {library.length === 0 && <p className="text-sm text-muted">No pictures with details yet (they are kept from the next upload on).</p>}
            <ul className="mt-2 grid gap-2 text-sm">
              {library.map((m) => (
                <li key={m.url} className="flex flex-wrap items-center gap-3" data-media-item={m.archived ? "archived" : "in-use"}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={m.url} alt="" className="h-10 w-14 rounded object-cover" />
                  <span className="font-semibold">{m.title}</span>
                  <span>{media.typeText(m.type)}</span>
                  <span>{media.sizeText(m.bytes)}</span>
                  {m.width && m.height ? <span>{m.width} by {m.height}</span> : null}
                  <span>Uploaded {m.uploaded}</span>
                  <span>{m.uses.length ? `Used on: ${m.uses.map((u) => (u === "home" ? "home page" : u === "logo" ? "logo" : `page ${u.slice(5)}`)).join(", ")}` : "Not used"}</span>
                  {m.archived && <span className="rounded-full bg-[#FFF8E1] px-2 text-xs font-bold text-[#5C4600]">Archived</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      {logoMode !== "url" && (
        <section id="logo-upload" className="mb-4 rounded-lg border border-line bg-white p-3" data-logo-upload>
          <h2 className="font-bold">Website Logo Upload</h2>
          <p className="text-sm text-muted">A PNG, JPG or WebP picture, at most 1 MB. {logoMode === "both" ? "It is used instead of the logo link while there is one." : "With none uploaded, the website keeps today's logo."}</p>
          {logoNow && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoNow} alt="The uploaded logo" className="mt-2 h-16 w-auto rounded bg-hu-sky p-1" />
          )}
          {sp.logoOk && <p role="status" className="mt-2 text-sm font-semibold text-[#13895C]">{sp.logoOk}</p>}
          {sp.logoErr && <p role="alert" className="mt-2 text-sm font-semibold text-[#C83A2F]">{sp.logoErr}</p>}
          <form action={uploadLogoAction} className="mt-2 flex flex-wrap items-center gap-2">
            <input type="file" name="logo" accept="image/png,image/jpeg,image/webp" required />
            <button className="rounded border border-line px-3 py-1 font-semibold">Upload Logo</button>
          </form>
        </section>
      )}
      {bookingPreview && (
        <p className="mb-4" data-online-booking-link>
          <Link href="/admin/website/online-booking" className="font-semibold underline">Try Online Booking (Only You See It)</Link>
        </p>
      )}
      {siteCheckOn && (
        <p className="mb-4" data-site-check-link>
          <Link href="/admin/website/site-check" className="font-semibold underline">Website Check: Accessibility, Search and Speed</Link>
        </p>
      )}
      {termsSeparate && (
        <form action={turnAllTermsOnAction} className="mb-4 flex flex-wrap items-center gap-3" data-terms-all-on>
          <span>Terms and Conditions: {termsAllOn ? "on in all four places (website, payment page, New booking, phone line)." : "separate switches (website, payment page, New booking, phone line)."}</span>
          {!termsAllOn && <button className="rounded border border-line px-3 py-1 font-semibold">Turn All On</button>}
        </form>
      )}
      <p className="mb-6 font-semibold" data-draft-count>
        {p.draftCount === 0 ? "No website drafts are waiting: both sides are the same." : `${p.draftCount} website ${p.draftCount === 1 ? "draft is" : "drafts are"} waiting to be published.`}
      </p>

      <h2 className="mb-2 text-xl font-bold">Home Page Words</h2>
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

      <h2 className="mb-2 mt-8 text-xl font-bold">How Each Page Shows in Google</h2>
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
                  <div className="text-xs font-bold text-muted">{side === "live" ? "Live Now" : "After the Drafts Are Published"}</div>
                  <div className="mt-1 text-xs text-[#202124]">hupupattractions.com{s.path === "/" ? "" : s.path}</div>
                  <div className="text-lg text-[#1a0dab]">{s[side].title}</div>
                  <div className="text-sm text-[#4d5156]">{s[side].description}</div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      <h2 className="mb-2 mt-8 text-xl font-bold">Website Switches</h2>
      <section className="card p-4" data-preview-switches>
        <div className="mb-1 text-sm font-semibold">Home page catalog card (Email me / Text me the catalog)</div>
        <Side live={p.switches.live.cardOn ? "On" : "Off"} draft={p.switches.draft.cardOn ? "On" : "Off"} />
        <div className="mb-1 mt-3 text-sm font-semibold">Most catalog sends from one internet address in 24 hours</div>
        <Side live={p.switches.live.perDay} draft={p.switches.draft.perDay} />
      </section>

      {/* Website plan rule R1 (Abraham, Dec 2, 2026): buttons for the lists (sections, menu links); saved as drafts */}
      <h2 className="mb-2 mt-8 text-xl font-bold">Home Page Sections</h2>
      <section className="card p-4">
        <SectionsControl initial={homeSections(p.raw.siteHomeSections).map((x) => ({ key: x.key, name: homeSectionName(x.key), on: x.on }))} />
      </section>
      <h2 className="mb-2 mt-8 text-xl font-bold">Menu Links</h2>
      <section className="card p-4">
        <MenuLinksControl initial={p.words.live.nav} />
      </section>

      {/* Website plan item 68 (Abraham, Dec 2, 2026): colors and logo are previewed here before they are published */}
      <h2 className="mb-2 mt-8 text-xl font-bold">Colors and Logo</h2>
      <section className="card p-4" data-preview-look>
        <div className="grid gap-4 sm:grid-cols-2">
          {(["live", "draft"] as const).map((side) => (
            <div key={side} className="rounded-lg border border-line p-3" data-look={side}>
              <div className="text-xs font-bold text-muted">{side === "live" ? "Live Now" : "After the Drafts Are Published"}</div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {COLOR_NAMES.map((n) => (
                  <div key={n} className="flex items-center gap-2 text-sm">
                    <span className="inline-block h-6 w-6 rounded border border-line" style={{ background: p.look[side].colors[n] }} aria-hidden />
                    <span>{COLOR_LABELS[n]}: {p.look[side].colors[n].toUpperCase()}</span>
                  </div>
                ))}
              </div>
              <div className="mt-3 rounded-lg p-3" style={{ background: p.look[side].colors.sky, color: p.look[side].colors.deep }}>
                <div className="text-sm font-extrabold" style={{ opacity: 0.85 }}>Right to Your Door</div>
                <div className="text-xl font-extrabold">Service Area</div>
                <span className="mt-2 inline-block rounded-full px-4 py-1 font-bold" style={{ background: p.look[side].colors.yellow }}>Call to Book</span>
              </div>
              <ul className="mt-2 text-xs text-muted">
                {readability(p.look[side].colors as never).map((r) => (
                  <li key={r.pair}>{r.pair}: {r.ratio.toFixed(2)} to 1{r.ratio < 4.5 ? " (too low)" : ""}</li>
                ))}
              </ul>
              <div className="mt-2 text-sm">Logo: {p.look[side].logo || "today's logo"}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Website plan rule R7 (Abraham, Dec 2, 2026): what Admin cannot change, with the reason */}
      <h2 className="mb-2 mt-8 text-xl font-bold">What Stays Fixed, and Why</h2>
      <section className="card p-4" data-website-locks>
        <ul className="space-y-3 text-sm">
          {WEBSITE_LOCKS.map((l) => (
            <li key={l.what}>
              <div className="font-semibold">{l.what}</div>
              <div className="text-muted">{l.why}</div>
            </li>
          ))}
        </ul>
      </section>

      <h2 className="mb-2 mt-8 text-xl font-bold">Every Website Setting</h2>
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left">
              <th className="p-2">Setting</th>
              <th className="p-2">Draft Waiting</th>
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
