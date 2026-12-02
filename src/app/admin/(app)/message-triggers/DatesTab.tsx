import ConfirmSubmit from "@/components/ConfirmSubmit";
import { SubmitButton } from "@/components/staff/SubmitButton";
import { configHistory } from "@/lib/config-versions";
import { messageDate } from "@/lib/dual-date";
import { getSettings } from "@/lib/settings";
import { MESSAGE_DATES_KEY, MESSAGE_DATE_LIST, hebrewOn } from "@/lib/message-dates";
import { saveMessageDatesAction, undoMessageDatesAction } from "./actions";

const eastern = (d: Date | string | null) => (d ? new Date(d).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");

/** Messages and triggers > Dates (new plan item 39): per message, the English date or English and Hebrew. */
export default async function DatesTab() {
  const raw = (await getSettings()).messageDates;
  const hist = (await configHistory(MESSAGE_DATES_KEY, 5)).filter((h) => h.status === "live" || h.status === "replaced");
  const sample = "2026-11-08";
  return (
    <div data-tab="dates">
      <section className="card mb-4 p-4" data-message-dates>
        <h2 className="text-lg font-bold">Dates in Texts and Emails</h2>
        <p className="text-sm text-muted">
          For each message: the English date only, as today (&ldquo;{messageDate(sample, false)}&rdquo;), or English and Hebrew (&ldquo;<span dir="auto">{messageDate(sample, true)}</span>&rdquo;). With the Hebrew date a text counts 70 characters per part instead of 160, so it can take more parts.
        </p>
        <form action={saveMessageDatesAction} className="mt-3 grid gap-3">
          {MESSAGE_DATE_LIST.map((m) => (
            <fieldset key={m.id} className="rounded-xl border border-line p-3 text-sm" data-date-message={m.id}>
              <legend className="px-1 font-semibold">{m.label} ({m.channel})</legend>
              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-2"><input type="radio" name={m.id} value="en" defaultChecked={!hebrewOn(m.id, raw)} /> English Only</label>
                <label className="flex items-center gap-2"><input type="radio" name={m.id} value="both" defaultChecked={hebrewOn(m.id, raw)} /> English and Hebrew</label>
              </div>
            </fieldset>
          ))}
          <div><SubmitButton>Save</SubmitButton></div>
        </form>
      </section>
      <section className="card p-4" data-dates-history>
        <h2 className="text-lg font-bold">History</h2>
        {hist.length ? (
          <>
            <ul className="mt-2 grid gap-1 text-sm">{hist.map((h) => <li key={h.id}>{eastern(h.publishedAt ?? h.createdAt)}: {h.reason}</li>)}</ul>
            <form action={undoMessageDatesAction} className="mt-2"><ConfirmSubmit message="Undo the last change to the dates in messages?" className="btn-ghost">Undo the Last Change</ConfirmSubmit></form>
          </>
        ) : (
          <p className="text-sm text-muted">No changes yet: every message shows the English date, as today.</p>
        )}
      </section>
    </div>
  );
}
