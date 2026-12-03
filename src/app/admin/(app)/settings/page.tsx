import NameSpeedForm from "./NameSpeedForm";
import LinkHoldForm from "./LinkHoldForm";
import MailingAddressForm from "./MailingAddressForm";
import { formatPhone } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import NotActive from "@/components/NotActive";
import { config } from "@/lib/config";
import { requireOwner } from "@/lib/auth";
import { SalesTaxForm } from "./PricingForms";
import { parseTaxConfirmation, taxRateConfirmed } from "@/lib/tax-confirm";
import { confirmTaxRateAction } from "./tax-confirm-actions";
import { dualDate } from "@/lib/dual-date";
import FeesTaxSection from "./FeesTaxSection";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { saveStartPayAction, undoStartPayAction } from "./hold-actions";
import PaymentMethodsSection from "./PaymentMethodsSection";
import { trustedMsg } from "@/lib/url-message";
import EmailSignatureForm from "./EmailSignatureForm";
import EmailLookSection from "./EmailLookSection";
import Segmented from "@/components/Segmented";
import { saveHandPriceOnAction } from "./look-actions";
import { EMAIL_SIGNATURE_DEFAULT } from "@/lib/email-brand";

function Row({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <div className="flex items-start gap-3 border-b border-line py-3 last:border-0">
      <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-sm font-black ${ok ? "bg-mint/20 text-[#13895C]" : "bg-sun/30 text-[#A87800]"}`}>{ok ? "✓" : "!"}</span>
      <div><div className="font-bold">{label}</div><div className="text-sm text-muted">{detail}</div></div>
    </div>
  );
}

export default async function SettingsPage({ searchParams }: { searchParams?: Promise<{ m?: string; ms?: string; ok?: string; oks?: string; hold?: string; holds?: string; holdErr?: string; holdErrs?: string }> }) {
  const sp = (await searchParams) ?? {};
  const feesMsg = trustedMsg(sp.ok, sp.oks) ?? trustedMsg(sp.m, sp.ms);
  await requireOwner("/admin/settings");
  const base = config.baseUrl();
  const settings = await getSettings();
  return (
    <div className="w-full">
      <h1 className="mb-1 text-2xl font-black sm:text-3xl">General Settings</h1>
      <p className="mb-5 text-muted">What&rsquo;s connected and working. The full list of what&rsquo;s waiting on an outside step is on <a className="underline" href="/admin/status">System Status</a>.</p>
      <NotActive k="sms" />
      <NotActive k="payments" />
      <NotActive k="email" />
      <NotActive k="recording" />
      <div className="card mb-5 p-5">
        <Row ok={Boolean(process.env.DATABASE_URL)} label="Database" detail="Bookings, customers and settings are saved." />
        <Row ok={config.twilioConfigured()} label="Phone Line and Texts" detail={config.twilioConfigured() ? `Hotline number ${formatPhone(process.env.TWILIO_PHONE_NUMBER)}` : "Not connected yet."} />
        <Row ok={config.resendConfigured()} label="Email" detail={config.resendConfigured() ? "Sign-in codes and receipts can go out by email." : "Not connected yet."} />
        <Row ok={config.solaConfigured()} label="Card Payments (Sola)" detail={config.solaConfigured() ? "Payment links work." : "Not connected yet."} />
        <Row ok={Boolean(process.env.SOLA_WEBHOOK_PIN)} label="Payment Updates From Sola" detail={process.env.SOLA_WEBHOOK_PIN ? "Paid orders update by themselves." : "Not connected yet."} />
        <Row ok={Boolean(config.adminPhone())} label="Staff Sign-in" detail={`Each staff member signs in with their own phone. The Owner's codes go to the number ending ${config.adminPhone().slice(-4) || "(not set)"}.`} />
      </div>
      <details className="card mb-5 p-5 text-sm" data-developer-notes>
        <summary className="cursor-pointer font-bold">Developer Notes (For Setup Only)</summary>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-muted">
          <li>These are set in Vercel: Project, Settings, Environment Variables.</li>
          <li>Phone and texts: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER.</li>
          <li>Email: RESEND_API_KEY.</li>
          <li>Payments: SOLA_PAYMENTSITE_NAME{config.solaConfigured() ? ` (now ${process.env.SOLA_PAYMENTSITE_NAME})` : ""}; payment updates go to {base}/api/sola/webhook with SOLA_WEBHOOK_PIN.</li>
        </ul>
      </details>
      <section className="card mb-6 p-5" id="email-signature">
        <h2 className="mb-3 text-lg font-extrabold">Email Signature</h2>
        <EmailSignatureForm initial={settings.emailSignature} fallback={EMAIL_SIGNATURE_DEFAULT} />
      </section>
      <EmailLookSection raw={String(settings.emailLook ?? "")} />
      <section className="card mb-6 p-5" id="hand-price" data-hand-price-switch>
        <h2 className="mb-1 text-lg font-extrabold">Price on an Order by Hand</h2>
        <p className="mb-3 text-sm text-muted">On: you can set an order&rsquo;s rentals amount yourself on the order page, with a reason (kept in Activity), and take it back. Delivery and sales tax are still added. Only before any payment; nothing is charged or refunded. Off (as today): nobody changes a price by hand.</p>
        <form action={saveHandPriceOnAction} className="flex flex-wrap items-center gap-3">
          <Segmented name="handPriceOn" defaultOn={settings.handPriceOn === true} ariaLabel="Price on an order by hand on or off" />
          <button className="btn-dark">Save</button>
        </form>
      </section>
      <section className="card mb-6 p-5" id="name-speed">
        <h2 className="mb-3 text-lg font-extrabold">Speed for Spoken Names</h2>
        <NameSpeedForm rate={String(settings.nameSpeakingRate)} />
      </section>
      <section className="card mb-6 p-5" id="link-holds">
        <h2 className="mb-3 text-lg font-extrabold">How Long a Payment Link Holds the Rentals</h2>
        <LinkHoldForm phone={String(settings.phoneLinkHoldMinutes)} admin={String(settings.adminLinkHoldMinutes)} />
        <p className="mt-2 text-xs text-muted">To put back the last change here, use Undo the Last Change under When the Customer Starts Paying (it covers both sections).</p>
      </section>
      {/* New plan item 60 (Abraham, Dec 2, 2026): the start-paying minutes, once per link or each time */}
      <section className="card mb-6 p-5" id="start-pay" data-start-pay>
        <h2 className="mb-1 text-lg font-extrabold">When the Customer Starts Paying</h2>
        <p className="mb-3 text-sm text-muted">When the customer presses to pay on a payment link, the hold restarts with these minutes (never shorter than the time left). Once per link is how it works today; each time gives the minutes again whenever they start paying again.</p>
        {(trustedMsg(sp.hold, sp.holds) ?? trustedMsg(sp.holdErr, sp.holdErrs)) && <p className="mb-3 rounded-xl bg-bg p-3 text-sm font-semibold" role="status">{trustedMsg(sp.hold, sp.holds) ?? trustedMsg(sp.holdErr, sp.holdErrs)}</p>}
        <form action={saveStartPayAction} className="flex flex-wrap items-end gap-4">
          <label className="block"><span className="label">Minutes When They Start Paying</span><input name="payStartMinutes" inputMode="numeric" defaultValue={String(settings.payStartMinutes)} className="input w-32" /></label>
          <div className="flex items-center gap-2"><Segmented name="payStartEachTime" defaultOn={settings.payStartEachTime === true || (settings.payStartEachTime as unknown) === "true"} ariaLabel="Each time they start paying" /> <span className="font-semibold">Each Time (Off = Once per Link)</span></div>
          <button className="btn-dark">Save</button>
        </form>
        <form action={undoStartPayAction} className="mt-3" data-hold-undo><ConfirmSubmit message="Undo the last change to the payment link holds or the start-paying minutes? Press again later to step back further." className="text-sm font-semibold text-navy underline">Undo the Last Change</ConfirmSubmit></form>
      </section>
      <section className="card mb-6 p-5" id="mailing-address">
        <h2 className="mb-3 text-lg font-extrabold">Mailing Address for Promotional Emails</h2>
        <MailingAddressForm initial={String(settings.emailMailingAddress ?? "")} />
      </section>
      <section className="card mb-6 p-5" id="tax">
        <h2 className="mb-3 text-lg font-extrabold">Sales Tax</h2>
        <SalesTaxForm initial={settings.salesTaxPercent} />
        {/* New plan WF-6-10 (Dec 3, 2026): who confirmed the rate and when; a warning until the rate in use is confirmed */}
        {(settings as { taxConfirmOn?: unknown }).taxConfirmOn === true && (() => {
          const c = parseTaxConfirmation((settings as { taxConfirmed?: unknown }).taxConfirmed);
          const ok = taxRateConfirmed(String(settings.salesTaxPercent), c);
          return (
            <div className="mt-3" data-tax-confirm={ok ? "confirmed" : "not-confirmed"}>
              {ok && c ? (
                <p className="text-sm text-muted">Confirmed {c.percent}% by {c.by} on {dualDate(c.day, "short")}{c.checkedWith ? ` (checked with ${c.checkedWith})` : ""}.</p>
              ) : (
                <p role="alert" className="rounded bg-yellow-100 p-2 text-sm font-semibold text-ink">{c ? `The rate changed since it was confirmed (${c.percent}% on ${dualDate(c.day, "short")}). ` : ""}The sales tax rate {String(settings.salesTaxPercent)}% is not confirmed yet. Please check it with your accountant, then confirm it here.</p>
              )}
              <form action={confirmTaxRateAction} className="mt-2 flex flex-wrap items-end gap-2">
                <label className="block"><span className="label">Checked With</span><input name="checkedWith" className="input" placeholder="Accountant" /></label>
                <button className="btn-ghost">Confirm This Rate</button>
              </form>
            </div>
          );
        })()}
      </section>
      <FeesTaxSection message={feesMsg} />
      <PaymentMethodsSection />
      <p className="text-sm text-muted">
        Other settings now live with their topic: <a className="underline" href="/admin/phone/settings">Phone Settings</a>, <a className="underline" href="/admin/delivery-settings">Delivery Settings</a> and{" "}
        <a className="underline" href="/admin/holidays">Business Hours &amp; Holidays</a>.
      </p>
    </div>
  );
}
