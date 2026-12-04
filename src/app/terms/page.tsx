import { seoMetadata } from "@/lib/site-seo";
import { notFound } from "next/navigation";
import LegalPage from "@/components/site/LegalPage";
import LegalText from "@/components/site/LegalText";
import { termsActive } from "@/lib/rental-terms";
import { BUSINESS_NAME_NB } from "@/lib/site-copy";

/** Title and description from Admin (website Phase W3, search listing), starting as today's; the rest as before. */
export async function generateMetadata() {
  // audit Dec 2, 2026: while Terms are off on this site the page is a 404, so it tells Google noindex only (not the
  // site's index, follow as well)
  const live = await (await import("@/lib/legal-pages")).termsLiveNow();
  return seoMetadata("terms", {
    alternates: { canonical: "/terms" },
    ...(live ? {} : { robots: { index: false, follow: true } }),
  });
}
export const revalidate = 3600;

export default async function Terms() {
  // Website plan item 69: the Owner's published text and date (Admin > Website: legal pages); none = today's page
  const own = await (await import("@/lib/legal-pages")).legalOverride("terms");
  const contact = await (await import("@/lib/site-content")).websiteContact(); // the website's phone and email (Admin, item 68)
  // Preview only until Abraham fills in the blanks: the live site has no /terms page yet.
  if (!(await (await import("@/lib/legal-pages")).termsLiveNow())) notFound(); // today's rule or the Owner's switch (item 69)
  // Capitals guide rule 7 (Nov 30, 2026): these ALL-CAPS headings are part of the stored, accepted Terms versions (a
  // legal record that must match this page), so they stay until Abraham decides (decision list)
  if (own.blocks) {
    return (
      <LegalPage title="TERMS AND CONDITIONS" updated={own.date ?? "November 2026"}>
        <LegalText blocks={own.blocks} marks={(await import("@/lib/doc-marks")).docMarksOn((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>)} />
      </LegalPage>
    );
  }
  return (
    <LegalPage title="TERMS AND CONDITIONS" updated={own.date ?? "November 2026"}>
      {/* Approved wording (Abraham, sections A-E), verbatim. The full business terms (sections 1-34) follow once the blanks are filled in. */}
      <p data-terms-entity className="text-xl font-bold">HUP UP ATTRACTIONS INC. (&ldquo;Hup Up Attractions&rdquo;)</p>

      <h2>A. ACCEPTANCE OF TERMS</h2>
      <p>
        By reserving, paying for, accepting delivery of, or using any equipment or services provided by Hup Up Attractions, you acknowledge that you have read, understood, and agree to be bound by all
        terms, conditions, policies, and notices contained herein, as well as any additional terms published on our website (
        <a className="underline" href="/">
          https://hupupattractions.com
        </a>
        ).
      </p>

      <h2>B. NO SIGNATURE REQUIRED</h2>
      <p>
        Completing a reservation or payment, including pressing # on our phone line or paying by our payment link, constitutes full acceptance of these Terms. No physical or electronic signature is required
        to make these Terms and Conditions binding upon you.
      </p>

      <h2>C. GENERAL RULES AND REGULATIONS</h2>
      <p>
        See Sections 9 through 13 (Bounce Houses and Inflatable Attractions, Laser Tag and Inflatable Mazes, Paddle Boats and Water Safety, Supervision of Minors, Participant Conduct and Safety Rules).
      </p>

      <h2>D. LIABILITY AND WAIVERS</h2>
      <p>See Sections 15 through 18 (Injuries and Incidents, Assumption of Ordinary Activity Risks, Limitation of Liability, Customer Responsibility for Claims and Damage).</p>

      <h2>E. MODIFICATIONS TO TERMS</h2>
      <p>
        Hup Up Attractions may update or modify these Terms and Conditions at any time. The most current version, with its effective date, will always be available at{" "}
        <a className="underline" href="/terms">
          https://hupupattractions.com/terms
        </a>
        . Changes apply to reservations made after the update; a reservation already confirmed follows the Terms in effect when it was made.
      </p>

      <hr className="my-8 border-line" />
      <p>These terms apply to rentals booked with {BUSINESS_NAME_NB} by phone or with our team.</p>
      <h2>Reservations</h2>
      <p>Reservations are made over the phone. A reservation is confirmed once payment is received or our team confirms it with you.</p>
      <h2>Delivery and Pickup</h2>
      <p>Delivery is available for an additional fee, which our team will quote when you book. We deliver rentals on your event date and pick them up as arranged with you. Please make sure the setup area is accessible and suitable for the rental.</p>
      <h2>Safety</h2>
      <p>Rentals must be used as instructed by our team and under adult supervision at all times.</p>
      <h2>Text Messages</h2>
      <p>
        We text you only with your consent, and order texts and promotional texts are separate choices. Promotional texts are sent only if you opt in, and agreeing is not required to book. Message
        frequency varies. Message and data rates may apply. Reply STOP to unsubscribe or HELP for help. See our <a className="underline" href="/sms-terms">SMS Terms</a>.
      </p>
      <h2>Contact</h2>
      <p>Call {contact.phoneDisplay} or email {contact.email}.</p>
    </LegalPage>
  );
}
