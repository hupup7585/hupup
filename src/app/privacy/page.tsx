import { seoMetadata } from "@/lib/site-seo";
import LegalPage from "@/components/site/LegalPage";
import LegalText from "@/components/site/LegalText";
import { BUSINESS_NAME_NB } from "@/lib/site-copy";
import { PROVIDER_DISCLOSURE, RECORD_RETENTION_MONTHS } from "@/lib/sms-consent-copy";
import { PRIVACY_V2, smsTermsV2Active } from "@/lib/sms-terms-v2";

/** Title and description from Admin (website Phase W3, search listing), starting as today's; the rest as before. */
export async function generateMetadata() {
  return seoMetadata("privacy", {
    alternates: { canonical: "/privacy" },
  });
}
export const revalidate = 3600;

export default async function Privacy() {
  // Website plan item 69: the Owner's published text and date (Admin > Website: legal pages); none = today's page
  const own = await (await import("@/lib/legal-pages")).legalOverride("privacy");
  const contact = await (await import("@/lib/site-content")).websiteContact(); // the website's phone and email (Admin, item 68)
  // coverage A493 (Off): one line about the pages-seen count, only while it is on (draft on previews; live = Owner's own)
  const { getSettings } = await import("@/lib/settings");
  const pagesLine = (await import("@/lib/lead-pages")).leadPagesPrivacyLine((await getSettings()) as unknown as Record<string, unknown>);
  // open question (Off): one line about analytics, ad codes and heat maps, only while analytics is on (same rule)
  const analyticsLine = (await import("@/lib/site-analytics")).analyticsPrivacyLine((await getSettings()) as unknown as Record<string, unknown>);
  if (own.blocks) {
    return (
      <LegalPage title="Privacy Policy" updated={own.date ?? "November 2026"}>
        <LegalText blocks={own.blocks} />
        {pagesLine && <p data-lead-pages-privacy>{pagesLine}</p>}
        {analyticsLine && <p data-analytics-privacy>{analyticsLine}</p>}
      </LegalPage>
    );
  }
  return (
    <LegalPage title="Privacy Policy" updated={own.date ?? "November 2026"}>
      <p>{BUSINESS_NAME_NB} respects your privacy. This policy explains what information we collect when you call, text, or book with us, and how we use it.</p>
      <h2>Information We Collect</h2>
      <ul>
        <li>Your name, phone number, email address, and delivery address when you make a reservation.</li>
        <li>Details of your booking, such as rental items, dates, and payment status.</li>
        <li>Calls and text messages you exchange with our hotline, including voicemail recordings.</li>
      </ul>
      {pagesLine && <p data-lead-pages-privacy>{pagesLine}</p>}
      {analyticsLine && <p data-analytics-privacy>{analyticsLine}</p>}
      <h2>How We Use It</h2>
      <ul>
        <li>To take and manage your reservation, arrange delivery and pickup, and contact you about your booking.</li>
        <li>To send booking confirmations, payment links, and delivery updates by text message.</li>
        <li>To send occasional promotional texts, only if you agreed to receive them.</li>
      </ul>
      <h2>Payments</h2>
      <p>Payments are processed securely by our payment provider. We do not store your full card number.</p>
      <h2>Text Messages</h2>
      <p>
        Message and data rates may apply. Reply STOP to stop receiving texts, or HELP for help. {PROVIDER_DISCLOSURE} Text messaging originator opt-in data and consent will not be shared with any third
        parties, except service providers as described here. We keep records of text consent, opt-outs, and the texts we send for at least {RECORD_RETENTION_MONTHS} months. See our{" "}
        <a className="underline" href="/sms-terms">SMS Terms</a>.
      </p>
      {smsTermsV2Active() && <p>{PRIVACY_V2}</p>}
      <h2>Sharing</h2>
      <p>We share information only with service providers that help us run our business, such as our phone, text messaging, and payment providers, and only as needed to provide our services.</p>
      <h2>Contact</h2>
      <p>Questions about this policy? Call us at {contact.phoneDisplay} or email {contact.email}.</p>
    </LegalPage>
  );
}
