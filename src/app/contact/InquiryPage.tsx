import { todayISO } from "@/lib/dates";
import { brandTitle } from "@/lib/title-style";
import { cutAtWord } from "@/lib/meta-description";
import { notFound } from "next/navigation";
import type { InquiryKind } from "@/lib/inquiry-copy";
import { getSiteContent } from "@/lib/site-content";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";
import { titleCase } from "@/lib/title-case";
import InquiryForm from "./InquiryForm";

/** New plan NP-W28..W33: one page per form; no page at all while its switch is off (or its words are not approved on the live site). */
export default async function InquiryPage({ kind }: { kind: InquiryKind }) {
  const words = await (await import("@/lib/inquiries")).inquiryFormNow(kind);
  if (!words) notFound();
  const c = await getSiteContent();
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <h1 className="text-4xl font-extrabold">{titleCase(kind === "organization" ? words.orgHeading : words.contactHeading)}</h1>
        <p className="mt-3 text-lg leading-relaxed">{kind === "organization" ? words.orgIntro : words.contactIntro}</p>
        <p className="mt-3 text-lg">
          <a href={`tel:${c.phoneE164}`} className="font-bold underline">{c.phoneDisplay}</a>
        </p>
        <div className="mt-8">
          <InquiryForm kind={kind} words={words} today={todayISO()} extra={kind === "contact" ? (await import("@/lib/inquiry-extra")).inquiryExtra((await (await import("@/lib/settings")).getSettings()) as Record<string, unknown>) : null} photos={kind === "contact" ? (await import("@/lib/inquiry-photos")).inquiryPhotos((await (await import("@/lib/settings")).getSettings()) as Record<string, unknown>, process.env, (await import("@/lib/r2")).r2Ready()) : null} pagesOn={(await import("@/lib/lead-pages")).leadPagesOn((await (await import("@/lib/settings")).getSettings()) as Record<string, unknown>)} />
        </div>
      </main>
      <SiteFooter c={c} />
    </div>
  );
}

/** Title and description; noindex while the words are the draft (the preview site is noindex anyway). */
export async function inquiryMetadata(kind: InquiryKind) {
  const { getSettings } = await import("@/lib/settings");
  const { inquiryWordsFor, inquiryWordsApproved, inquiryFormOn } = await import("@/lib/inquiries");
  const s = (await getSettings()) as Record<string, unknown>;
  // the form is off: the page is "unavailable", so no form words (maybe still draft) in the tab title (audit Dec 3)
  if (!inquiryFormOn(kind, s)) return { title: "Page Unavailable | Hup Up Attractions", robots: { index: false, follow: true }, description: null };
  const w = inquiryWordsFor(s);
  const heading = titleCase(kind === "organization" ? w.orgHeading : w.contactHeading);
  return {
    title: brandTitle(heading, s),
    description: cutAtWord(kind === "organization" ? w.orgIntro : w.contactIntro),
    alternates: { canonical: kind === "organization" ? "/contact/organizations" : "/contact" },
    ...(inquiryWordsApproved(s) ? {} : { robots: { index: false, follow: false } }),
  };
}
