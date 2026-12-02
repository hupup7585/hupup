import Link from "next/link";
import { eq } from "drizzle-orm";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import Segmented from "@/components/Segmented";
import { SubmitButton } from "@/components/staff/SubmitButton";
import { db, schema } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import { configHistory } from "@/lib/config-versions";
import { ALERTS_KEY, INFO_TEXT_PHONE_DEFAULT, OWNER_ALERT_LIST, loadAlerts, routeOf } from "@/lib/owner-alert-routes";
import { saveAlertAction, saveInfoPhoneAction, undoAlertsAction } from "./actions";

const VIA = { email: "Email", text: "Text", both: "Email and Text" } as const;
const eastern = (d: Date | string | null) => (d ? new Date(d).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");

/** Messages and triggers > Owner alerts (new plan item 37). */
export default async function AlertsTab() {
  const [state, staff, hist] = await Promise.all([loadAlerts(), db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name, role: schema.adminUsers.role }).from(schema.adminUsers).where(eq(schema.adminUsers.active, true)), configHistory(ALERTS_KEY, 5)]);
  const published = hist.filter((h) => h.status === "live" || h.status === "replaced");
  return (
    <div data-tab="alerts">
      <section className="card mb-4 p-4" data-owner-alerts>
        <h2 className="text-lg font-bold">Owner Alerts</h2>
        <p className="text-sm text-muted">Each alert the system sends to you: on or off, by email, text or both, and which staff also get it. Alerts about money always stay on and always keep the email to you; you can still add text and staff. The words of the alerts stay as they are for now (Needs Claude to connect to edit them).</p>
        <ul className="mt-3 grid gap-3">
          {OWNER_ALERT_LIST.map((a) => {
            const r = routeOf(state, a.id);
            return (
              <li key={a.id} id={a.id} className="rounded-xl border border-line p-3" data-alert={a.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <b>{a.label}</b>
                  {a.money && <span className="rounded-full bg-bg px-2 py-0.5 text-xs font-semibold text-muted" data-locked>Always On: {a.money}</span>}
                </div>
                <p className="text-xs text-muted">Today: {a.today}.</p>
                {a.ownSwitch ? (
                  <p className="mt-1 text-sm">Set on the <Link className="font-semibold text-navy underline" href={a.ownSwitch.page}>{a.ownSwitch.label}</Link>.</p>
                ) : (
                  <form action={saveAlertAction} className="mt-2 flex flex-wrap items-end gap-3 text-sm">
                    <input type="hidden" name="id" value={a.id} />
                    {a.money ? <input type="hidden" name="on" value="on" /> : <span className="flex items-center gap-2">On or Off <Segmented name="on" defaultOn={r.on} ariaLabel={`${a.label} on or off`} /></span>}
                    {a.textOnly ? (
                      <input type="hidden" name="via" value="text" />
                    ) : (
                      <label className="grid gap-1">How<select name="via" defaultValue={r.via} className="input">{(a.money ? (["email", "both"] as const) : (["email", "text", "both"] as const)).map((v) => <option key={v} value={v}>{VIA[v]}</option>)}</select></label>
                    )}
                    {!a.textOnly && staff.length > 0 && (
                      <fieldset className="grid gap-1"><legend>Also To</legend><div className="flex flex-wrap gap-2">{staff.map((s) => <label key={s.id} className="flex items-center gap-1"><input type="checkbox" name="staff" value={s.id} defaultChecked={r.staff.includes(s.id)} /> {s.name}</label>)}</div></fieldset>
                    )}
                    <SubmitButton className="btn-ghost">Save</SubmitButton>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="card mb-4 p-4" id="info-phone" data-info-phone>
        <h2 className="text-lg font-bold">Number for info@ Emails by Text</h2>
        <p className="text-sm text-muted">Every email to info@ is texted to this cell, and MORE (for the full email) works only from it. Now: {formatPhone(state.infoTextPhone || INFO_TEXT_PHONE_DEFAULT)}. Empty = (845) 777-7585.</p>
        <form action={saveInfoPhoneAction} className="mt-2 flex flex-wrap items-end gap-2">
          <input name="phone" defaultValue={state.infoTextPhone} placeholder="(845) 777-7585" className="input w-56" aria-label="Number for info@ texts" />
          <SubmitButton>Save</SubmitButton>
        </form>
      </section>

      <section className="card p-4" data-alert-history>
        <h2 className="text-lg font-bold">History</h2>
        {published.length ? (
          <>
            <ul className="mt-2 grid gap-1 text-sm">{published.map((h) => <li key={h.id}>{eastern(h.publishedAt ?? h.createdAt)}: {h.reason}</li>)}</ul>
            <form action={undoAlertsAction} className="mt-2"><ConfirmSubmit message="Undo the last change to the Owner alerts? The alerts from before it come back now." className="btn-ghost">Undo the Last Change</ConfirmSubmit></form>
          </>
        ) : (
          <p className="text-sm text-muted">No changes yet: every alert works as today.</p>
        )}
      </section>
    </div>
  );
}
