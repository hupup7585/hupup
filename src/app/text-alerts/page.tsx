import { seoMetadata } from "@/lib/site-seo";
import { getSiteContent } from "@/lib/site-content";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";
import { smsSignupNotActive, smsTermsV2Active, webConsentCopy } from "@/lib/sms-terms-v2";
import { smsNumberDisplay } from "@/lib/sms-number";
import SignUpForm from "./SignUpForm";
import { titleCase } from "@/lib/title-case";
import { keepName } from "@/lib/site-copy";
import { signUpsDisabledReason } from "./actions";

/** Title and description from Admin (website Phase W3, search listing), starting as today's; the rest as before. */
export async function generateMetadata() {
  return seoMetadata("textAlerts", {
    alternates: { canonical: "/text-alerts" },
  });
}
export const dynamic = "force-dynamic";

/** SMS enrollment only: nothing to order or pay for here (the site stays information only). */
export default async function TextAlerts() {
  const c = await getSiteContent();
  const copy = webConsentCopy();
  const promoWords = (await (await import("@/lib/website-promo-consent")).websitePromoConsent()).marketing; // deep check W-01
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <h1 className="text-4xl font-extrabold">{titleCase(c.words.textUpdatesHeading)}</h1>
        <p className="mt-3 text-lg leading-relaxed">{keepName(c.words.textUpdatesIntro)}</p>
        <div className="mt-8">
          <SignUpForm
            codeWords={await (await import("@/lib/signup-code-mode")).codeWordsNow()}
            greyLine={(await import("@/lib/decided-alternatives")).greyLineFor("textAlerts", (await (await import("@/lib/settings")).getSettings()) as never, (await import("@/lib/sms-grey-line")).SMS_GREY_LINE)}
            samplePhone={(await import("@/lib/decided-alternatives")).samplePhoneOn((await (await import("@/lib/settings")).getSettings()) as never)}
            transactionalText={copy.transactional}
            marketingText={promoWords}
            phoneExample={(await (await import("@/lib/site-a11y")).a11yExtrasOn()) ? (await import("@/lib/site-a11y")).PHONE_EXAMPLE_WORDS : null}
            smsNumber={smsNumberDisplay()}
            disabledReason={await signUpsDisabledReason()}
            v3={smsTermsV2Active()}
            notActive={smsSignupNotActive()}
            done={{ title: c.words.signupDoneTitle, line: c.words.signupDoneLine }}
            joinedLine={c.words.promoJoinedLine}
          />
        </div>
      </main>
      <SiteFooter c={c} />
    </div>
  );
}
