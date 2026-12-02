import ConfirmSubmit from "@/components/ConfirmSubmit";
import Segmented from "@/components/Segmented";
import { SubmitButton } from "@/components/staff/SubmitButton";
import { configHistory } from "@/lib/config-versions";
import { EMAIL_LOOK_DEFAULT, EMAIL_LOOK_KEY, LOOK_COLORS, LOOK_LIMITS, emailLookOf } from "@/lib/email-look";
import { brandedEmail } from "@/lib/email-brand";
import { config } from "@/lib/config";
import { resetEmailLookAction, saveEmailLookAction, undoEmailLookAction } from "./look-actions";

const eastern = (d: Date | string | null) => (d ? new Date(d).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");

/** General Settings > Email look (new plan item 38): colors, logo and text size of every email, with a preview. */
export default async function EmailLookSection({ raw }: { raw: string }) {
  const look = emailLookOf(raw);
  const hist = (await configHistory(EMAIL_LOOK_KEY, 5)).filter((h) => h.status === "live" || h.status === "replaced");
  const preview = brandedEmail("Hi,\n\nThis is how an email looks with these settings.", { baseUrl: config.siteUrl(), look, button: { label: "View the Catalog", url: config.siteUrl() } }).html;
  return (
    <section className="card mb-6 p-5" id="email-look" data-email-look>
      <h2 className="mb-1 text-lg font-extrabold">Email Look</h2>
      <p className="mb-3 text-sm text-muted">The colors, logo and text size of every email we send. The words, the signature (above) and the unsubscribe footer of promotional emails stay as they are. The business name at the top is always Hup Up Attractions Inc.</p>
      <form action={saveEmailLookAction} className="grid gap-3 sm:grid-cols-2">
        {LOOK_COLORS.map((c) => (
          <label key={c.key} className="grid gap-1 text-sm">
            <span className="font-semibold">{c.label}</span>
            <span className="flex items-center gap-2">
              <input type="color" name={c.key} defaultValue={look[c.key]} className="h-9 w-14 rounded border border-line" aria-label={c.label} />
              <span className="text-xs text-muted">Today: {EMAIL_LOOK_DEFAULT[c.key]}</span>
            </span>
            <span className="text-xs text-muted">{c.help}</span>
          </label>
        ))}
        <div className="grid gap-1 text-sm">
          <span className="font-semibold">Logo</span>
          <Segmented name="logoOn" defaultOn={look.logoOn} ariaLabel="Logo on or off" />
          <span className="text-xs text-muted">The Hup Up logo at the top left. Off = only the business name.</span>
        </div>
        <label className="grid gap-1 text-sm">
          <span className="font-semibold">Logo Size (Pixels)</span>
          <input type="number" name="logoWidth" min={LOOK_LIMITS.logoWidth.min} max={LOOK_LIMITS.logoWidth.max} defaultValue={look.logoWidth} className="input w-28" />
          <span className="text-xs text-muted">How wide the logo is shown, {LOOK_LIMITS.logoWidth.min} to {LOOK_LIMITS.logoWidth.max}. Today: {EMAIL_LOOK_DEFAULT.logoWidth}.</span>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-semibold">Text Size (Pixels)</span>
          <input type="number" name="fontSize" min={LOOK_LIMITS.fontSize.min} max={LOOK_LIMITS.fontSize.max} defaultValue={look.fontSize} className="input w-28" />
          <span className="text-xs text-muted">The size of the message text, {LOOK_LIMITS.fontSize.min} to {LOOK_LIMITS.fontSize.max}. Today: {EMAIL_LOOK_DEFAULT.fontSize}.</span>
        </label>
        <div className="sm:col-span-2"><SubmitButton>Save</SubmitButton></div>
      </form>
      <details className="mt-4">
        <summary className="cursor-pointer text-sm font-semibold">Preview</summary>
        <iframe title="Email preview" srcDoc={preview} className="mt-2 h-[520px] w-full rounded-xl border border-line bg-white" sandbox="" />
      </details>
      <div className="mt-4 text-sm" data-look-history>
        <h3 className="font-bold">History</h3>
        {hist.length ? (
          <>
            <ul className="mt-1 grid gap-1">{hist.map((h) => <li key={h.id}>{eastern(h.publishedAt ?? h.createdAt)}: {h.reason}</li>)}</ul>
            <div className="mt-2 flex flex-wrap gap-2">
              <form action={undoEmailLookAction}><ConfirmSubmit message="Undo the last change to the email look?" className="btn-ghost">Undo the Last Change</ConfirmSubmit></form>
              <form action={resetEmailLookAction}><ConfirmSubmit message="Go back to today's email look (the colors from Nov 17, 2026)?" className="btn-ghost">Back to the Original Look</ConfirmSubmit></form>
            </div>
          </>
        ) : (
          <p className="text-muted">No changes yet: emails look as today.</p>
        )}
      </div>
    </section>
  );
}
