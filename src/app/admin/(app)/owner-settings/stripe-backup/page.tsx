import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { trustedMsg } from "@/lib/url-message";
import { backupView, TIMEOUT_DEFAULT, TIMEOUT_MAX, TIMEOUT_MIN, type KeyField } from "@/lib/stripe-backup";
import { SubmitButton } from "@/components/staff/SubmitButton";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { optionsAction, removeKeyAction, saveKeyAction, switchAction, testAction } from "./actions";

export const metadata = { title: "Stripe Backup | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

const FIELDS: { k: KeyField; label: string; hint: string }[] = [
  { k: "publishable", label: "Publishable Key", hint: "Starts with pk_test_ or pk_live_ (Stripe > Developers > API keys)." },
  { k: "secret", label: "Secret Key", hint: "Starts with sk_test_ or sk_live_ (or a restricted key, rk_...)." },
  { k: "webhook", label: "Webhook Signing Secret", hint: "Starts with whsec_ (Stripe > Developers > Webhooks, endpoint https://hupupattractions.com/api/stripe/webhook, events checkout.session.completed, charge.refunded, refund.updated and charge.dispute.*)." },
];

/**
 * Q22 (Abraham, Dec 1, 2026, 11:38 PM ET): Settings > Payments > Stripe Backup. Owner only. Sola is the only processor
 * while the switch is Off (the default). Keys are stored encrypted and only their last 4 are shown.
 */
export default async function StripeBackupPage({ searchParams }: { searchParams: Promise<{ ok?: string; oks?: string; err?: string; errs?: string }> }) {
  await requireOwner("/admin/owner-settings/stripe-backup");
  const sp = await searchParams;
  const v = await backupView();
  const ok = trustedMsg(sp.ok, sp.oks);
  const err = trustedMsg(sp.err, sp.errs);
  return (
    <div className="w-full max-w-3xl">
      <p className="text-sm">
        <Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Payments
      </p>
      <h1 className="text-2xl font-black sm:text-3xl">Stripe Backup</h1>
      <p className="mb-4 mt-1 text-muted">
        Sola takes every payment. With the Stripe backup On, a payment goes to Stripe only when Sola fails (cannot be reached, does not answer within the seconds below, or answers with a server error). A declined card never switches to Stripe. Before any Stripe charge, Sola is checked for the order, so nobody pays twice. You get an email each time a payment goes through Stripe, and when Sola fails while the backup is Off.
      </p>
      {ok && <p className="mb-4 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]" data-sb-msg="ok">{ok}</p>}
      {err && <p className="mb-4 rounded-xl bg-[#FFE6E4] p-3 font-semibold text-[#C83A2F]" data-sb-msg="err">{err}</p>}

      <section className="card mb-4 p-4" data-sb-switch={v.on ? "on" : "off"}>
        <h2 className="font-bold">Stripe Backup Switch</h2>
        <p className="mt-1 text-sm">
          Now: <b>{v.on ? "On" : "Off"}</b>
          {v.mode ? ` (Stripe ${v.mode} mode)` : ""}. {v.on ? "When Sola fails, the website, payment links and card payments by phone go to Stripe." : "Sola only."}
        </p>
        {!v.ready && <p className="mt-1 text-sm text-muted">To turn it on, save first: {v.missing.join(", ")}.</p>}
        <form action={switchAction} className="mt-3">
          <input type="hidden" name="on" value={v.on ? "0" : "1"} />
          <ConfirmSubmit className="btn-primary" message={v.on ? "Turn the Stripe backup off? Sola only." : "Turn the Stripe backup on? When Sola fails, payments go to Stripe."}>
            {v.on ? "Turn Off" : "Turn On"}
          </ConfirmSubmit>
        </form>
      </section>

      <section className="card mb-4 p-4">
        <h2 className="font-bold">Stripe Keys</h2>
        <p className="mt-1 text-sm text-muted">Paste each key and press Save. Keys are stored encrypted; after saving, only the last 4 characters are shown. Use test keys together or live keys together.</p>
        <div className="mt-3 grid gap-4">
          {FIELDS.map(({ k, label, hint }) => (
            <div key={k} data-sb-key={k}>
              <form action={saveKeyAction} className="grid gap-1">
                <input type="hidden" name="field" value={k} />
                <label className="text-sm font-semibold" htmlFor={`sb-${k}`}>{label}</label>
                <p className="text-xs text-muted">
                  {hint} Saved: {v.keys[k] ? <b data-sb-last4={k}>•••• {v.keys[k]!.last4}</b> : "none"}
                </p>
                <div className="flex flex-wrap gap-2">
                  <input id={`sb-${k}`} name="value" type="password" autoComplete="off" className="input min-w-0 flex-1" placeholder={v.keys[k] ? "Paste a new value to replace it" : ""} />
                  <SubmitButton className="btn-primary">Save</SubmitButton>
                </div>
              </form>
              {v.keys[k] && (
                <form action={removeKeyAction} className="mt-1">
                  <input type="hidden" name="field" value={k} />
                  <ConfirmSubmit className="text-sm font-semibold text-[#C83A2F] underline" message={`Remove the saved ${label.toLowerCase()}? The Stripe backup turns off without it.`}>
                    Remove
                  </ConfirmSubmit>
                </form>
              )}
            </div>
          ))}
        </div>
        <form action={testAction} className="mt-4">
          <input type="hidden" name="which" value="stripe" />
          <SubmitButton className="btn-secondary" pendingLabel="Testing...">Test Stripe Connection</SubmitButton>
        </form>
      </section>

      {/* Payments audit (Dec 2, 2026): rules R6 and R7 */}
      <p className="mb-4 text-xs text-muted" data-stripe-backup-locked>
        Locked, no Undo button here: the keys and the switch decide where real card payments go, so an undo could bring back a removed key or turn Stripe back on without the safety check. Change them here directly. Every change is saved in Activity.
      </p>
      <section className="card mb-4 p-4">
        <h2 className="font-bold">Phone and When to Switch</h2>
        <form action={optionsAction} className="mt-2 grid gap-3">
          <div className="grid gap-1">
            <label className="text-sm font-semibold" htmlFor="sb-connector">Twilio Pay Connector Name</label>
            <p className="text-xs text-muted">The Stripe connector&apos;s unique name in the Twilio console (payment subaccount, Voice &gt; Pay Connectors), exactly as written there.</p>
            <input id="sb-connector" name="connector" defaultValue={v.connector} className="input" autoComplete="off" />
          </div>
          <div className="grid gap-1">
            <label className="text-sm font-semibold" htmlFor="sb-timeout">Seconds to Wait for Sola</label>
            <p className="text-xs text-muted">
              From {TIMEOUT_MIN} to {TIMEOUT_MAX}; {TIMEOUT_DEFAULT} by default. Sola not answering within this time counts as a failure.
            </p>
            <input id="sb-timeout" name="timeoutSec" type="number" min={TIMEOUT_MIN} max={TIMEOUT_MAX} defaultValue={v.timeoutSec} className="input w-32" />
          </div>
          <fieldset className="grid gap-1">
            <legend className="text-sm font-semibold">Failures That Switch to Stripe</legend>
            <label className="text-sm">
              <input type="checkbox" name="onDown" defaultChecked={v.onDown} /> Sola Cannot Be Reached
            </label>
            <label className="text-sm">
              <input type="checkbox" name="onTimeout" defaultChecked={v.onTimeout} /> Sola Does Not Answer in Time
            </label>
            <label className="text-sm">
              <input type="checkbox" name="onServerError" defaultChecked={v.onServerError} /> Sola Answers with a Server Error
            </label>
            <p className="text-xs text-muted">A declined card never switches to Stripe; it follows the card retry rule.</p>
          </fieldset>
          <div>
            <SubmitButton className="btn-primary">Save</SubmitButton>
          </div>
        </form>
        <form action={testAction} className="mt-4">
          <input type="hidden" name="which" value="twilio" />
          <SubmitButton className="btn-secondary" pendingLabel="Testing...">Test Twilio Pay Connector</SubmitButton>
        </form>
      </section>
    </div>
  );
}
