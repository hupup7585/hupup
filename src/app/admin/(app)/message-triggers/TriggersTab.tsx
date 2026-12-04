import Link from "next/link";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { SubmitButton } from "@/components/staff/SubmitButton";
import Segmented from "@/components/Segmented";
import { getSettings } from "@/lib/settings";
import { configHistory } from "@/lib/config-versions";
import { loadTemplates } from "@/lib/message-templates";
import { BUILTIN_TRIGGERS, NEW_EVENTS, TRIGGERS_KEY, loadTriggers, triggerStatus, type CustomTrigger } from "@/lib/message-triggers";
import { isOwnTriggersOn, triggerJobLast, triggerLastSent } from "@/lib/own-triggers";
import { addTriggerAction, editTriggerAction, moveTriggerAction, removeTriggerAction, toggleTriggerAction, undoTriggersAction } from "./actions";

const CH = { text: "Text", email: "Email", both: "Text and Email" } as const;
const eastern = (d: Date | string | null) => (d ? new Date(d).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");

/** Messages and triggers > Triggers (new plan item 34): when each text or email is sent. */
export default async function TriggersTab() {
  const [s, mine, templates, hist] = await Promise.all([getSettings(), loadTriggers(), loadTemplates(), configHistory(TRIGGERS_KEY, 5)]);
  const settings = s as unknown as Record<string, unknown>;
  const published = hist.filter((h) => h.status === "live" || h.status === "replaced");
  const choices = templates.custom.filter((c) => c.use === "other");
  const sendOn = isOwnTriggersOn(settings); // deep check A-23
  const approved = (key: string) => Boolean(templates.custom.find((c) => `custom.${c.id}` === key)?.text);
  // new plan CR-20-1: last send per trigger and the job's last run and error (read only)
  const [lastSent, jobLast] = await Promise.all([triggerLastSent(mine.map((t) => t.id)).catch(() => new Map<string, { at: Date; count: number }>()), triggerJobLast().catch(() => null)]);
  return (
    <div data-tab="triggers">
      <section className="card mb-4 p-4" data-builtin-triggers>
        <h2 className="text-lg font-bold">Triggers Working Today</h2>
        <p className="text-sm text-muted">What the system sends by itself today, exactly as it works now. Each shows what turns it on or off. The ones that protect money or the law always stay on, and say why.</p>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted"><th className="py-1 pr-3">When</th><th className="pr-3">Who Gets It</th><th className="pr-3">How</th><th className="pr-3">Template</th><th className="pr-3">Delay</th><th>On or Off</th></tr></thead>
            <tbody>
              {BUILTIN_TRIGGERS.map((t) => {
                const on = t.switchKey ? Boolean(settings[t.switchKey]) : true;
                return (
                  <tr key={t.id} className="border-t border-line align-top" data-trigger={t.id}>
                    <td className="py-1.5 pr-3 font-semibold">{t.event}</td>
                    <td className="pr-3">{t.who}</td>
                    <td className="pr-3">{CH[t.channel]}</td>
                    <td className="pr-3">{t.template}</td>
                    <td className="pr-3">{t.delay}</td>
                    <td>
                      {t.locked ? (
                        <span className="text-xs text-muted" data-locked>Always on: {t.locked}.</span>
                      ) : t.switchPage ? (
                        <span className="text-xs">{t.switchKey ? <b>{on ? "On" : "Off"}</b> : null} {t.switchKey ? "· " : ""}<Link className="font-semibold text-navy underline" href={t.switchPage}>Change It</Link></span>
                      ) : (
                        <span className="text-xs text-muted">On (its switch is coming to Owner Alerts)</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card mb-4 p-4" data-custom-triggers>
        <h2 className="text-lg font-bold">Your Own Triggers</h2>
        <p className="text-sm text-muted">Add a trigger for anything you want sent, for example a reminder the day before delivery or a thank-you after pickup. They send by themselves only while the switch “Your own triggers send” (All Settings, Texts and emails) is on, and only with template words you approved; it is {sendOn ? "on" : "off"} now. Each is sent once per order, never on Shabbos or Yom Tov (it waits until after). “Something else” still needs Claude to connect it. Write the words first under <Link className="font-semibold text-navy underline" href="/admin/message-triggers?tab=templates">Templates</Link> (Used for: Other).</p>
        {jobLast && <p className="mt-2 text-xs" data-trigger-job-last>Last check: {eastern(jobLast.at)}{jobLast.ok === false ? ` · last error: ${jobLast.error ?? "unknown"}` : ""}</p>}
        {mine.length > 0 && (
          <ol className="mt-3 grid gap-2">
            {mine.map((t, i) => (
              <li key={t.id} id={t.id} className="rounded-xl border border-line p-3" data-my-trigger={t.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <b>{t.name}</b>
                  {(() => { const st = triggerStatus(t, sendOn, approved(t.template)); return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${st.connected ? "bg-mint/15 text-[#13895C]" : "bg-[#FFF4D6]"}`} data-needs-claude={st.connected ? undefined : true} data-trigger-status>{st.label}</span>; })()}
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${t.on ? "bg-mint/15 text-[#13895C]" : "bg-[#FFE6E4] text-[#C83A2F]"}`}>{t.on ? "On" : "Off"}</span>
                  <span className="ml-auto flex gap-1">
                    <form action={moveTriggerAction}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="dir" value="up" /><button className="btn-ghost px-2 py-1 text-xs" disabled={i === 0}>Up</button></form>
                    <form action={moveTriggerAction}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="dir" value="down" /><button className="btn-ghost px-2 py-1 text-xs" disabled={i === mine.length - 1}>Down</button></form>
                    <form action={toggleTriggerAction}><input type="hidden" name="id" value={t.id} /><button className="btn-ghost px-2 py-1 text-xs">{t.on ? "Turn Off" : "Turn On"}</button></form>
                  </span>
                </div>
                <p className="mt-1 text-sm">{NEW_EVENTS[t.event]} · to the {t.who} · {CH[t.channel]} · {t.template ? (choices.find((c) => `custom.${c.id}` === t.template)?.label ?? "a removed template") : "no template yet"} · {t.delayMinutes ? `${t.delayMinutes} minutes later` : "right away"}</p>
                <p className="mt-1 text-xs text-muted" data-trigger-last>{(() => { const l = lastSent.get(t.id); return l ? `Last sent ${eastern(l.at)} · ${l.count} ${l.count === 1 ? "order" : "orders"} so far` : "Not sent yet"; })()}</p>
                <details className="mt-1 text-sm"><summary className="cursor-pointer font-semibold text-navy">Edit</summary><TriggerForm action={editTriggerAction} t={t} choices={choices} button="Save" /></details>
                <form action={removeTriggerAction} className="mt-1"><input type="hidden" name="id" value={t.id} /><ConfirmSubmit message={`Remove "${t.name}"? Undo the Last Change brings it back.`} className="text-xs font-semibold text-[#C83A2F] underline">Remove</ConfirmSubmit></form>
              </li>
            ))}
          </ol>
        )}
        <h3 className="mt-4 font-bold">Add a Trigger</h3>
        <TriggerForm action={addTriggerAction} choices={choices} button="Add Trigger" />
      </section>

      <section className="card p-4" data-trigger-history>
        <h2 className="text-lg font-bold">History</h2>
        {published.length ? (
          <>
            <ul className="mt-2 grid gap-1 text-sm">{published.map((h) => <li key={h.id}>{eastern(h.publishedAt ?? h.createdAt)}: {h.reason}</li>)}</ul>
            <form action={undoTriggersAction} className="mt-2"><ConfirmSubmit message="Undo the last change to your triggers? The list from before it comes back now." className="btn-ghost">Undo the Last Change</ConfirmSubmit></form>
          </>
        ) : (
          <p className="text-sm text-muted">No triggers of your own yet.</p>
        )}
      </section>
    </div>
  );
}

function TriggerForm({ action, t, choices, button }: { action: (f: FormData) => Promise<void>; t?: CustomTrigger; choices: { id: string; label: string }[]; button: string }) {
  return (
    <form action={action} className="mt-2 grid gap-2 sm:grid-cols-2">
      {t && <input type="hidden" name="id" value={t.id} />}
      <label className="grid gap-1 text-sm sm:col-span-2">Name<input name="name" required maxLength={80} defaultValue={t?.name} className="input" /></label>
      <label className="grid gap-1 text-sm">When<select name="event" defaultValue={t?.event ?? "day_before_delivery"} className="input">{Object.entries(NEW_EVENTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="grid gap-1 text-sm">Who Gets It<select name="who" defaultValue={t?.who ?? "customer"} className="input"><option value="customer">The Customer</option><option value="owner">The Owner</option></select></label>
      <label className="grid gap-1 text-sm">How<select name="channel" defaultValue={t?.channel ?? "text"} className="input"><option value="text">Text</option><option value="email">Email</option><option value="both">Text and Email</option></select></label>
      <label className="grid gap-1 text-sm">Template<select name="template" defaultValue={t?.template ?? ""} className="input"><option value="">None Yet</option>{choices.map((c) => <option key={c.id} value={`custom.${c.id}`}>{c.label}</option>)}</select></label>
      <label className="grid gap-1 text-sm">Delay (Minutes After the Event; 0 = Right Away)<input name="delayMinutes" type="number" min={0} max={43200} defaultValue={t?.delayMinutes ?? 0} className="input" /></label>
      <div className="flex items-center gap-2 text-sm">On or Off <Segmented name="on" defaultOn={t?.on ?? true} ariaLabel="Trigger on or off" /></div>
      <div className="sm:col-span-2"><SubmitButton>{button}</SubmitButton></div>
    </form>
  );
}
