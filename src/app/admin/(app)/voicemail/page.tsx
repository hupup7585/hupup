import { codeSwitch } from "@/lib/code-switches";
import { TZ as BUSINESS_TZ } from "@/lib/dates";
import { OWNER_BOX_PRIVATE_NOTE } from "@/lib/vm-privacy";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { Download, Phone } from "lucide-react";
import { desc } from "drizzle-orm";
import { requireStaff } from "@/lib/auth";
import { ensurePersonalBoxes } from "@/lib/vm-boxes";
import { formatPhone } from "@/lib/phone";
import { TEXT_ALERTS_NOT_ACTIVE, hiddenVoicemails, listVoicemails, mainBox, textingActive } from "@/lib/voicemail";
import { getSettings } from "@/lib/settings";
import { db, schema } from "@/lib/db";
import { PROMPTS } from "@/lib/ivr/prompts";
import { setVmPinAction, setBoxPasswordAction, deleteVoicemailAction, purgeVoicemailAction, restoreVoicemailAction, saveBoxAction, setHeardAction, setUrgentAction } from "./actions";
import { dualDateTime } from "@/lib/dual-date";
import { CALL_OUT_LIVE_APPROVED, VM_ACCESS_LIVE_APPROVED, recentVmAccess, vmAccessRules, vmLockedUntil, vmPinSet } from "@/lib/vm-access";
import Segmented from "@/components/Segmented";
import { loadWords, word } from "@/lib/customer-words";

export const metadata = { title: "Voicemail · Hup Up Attractions", robots: { index: false } };

export const dynamic = "force-dynamic";

const TZ = BUSINESS_TZ;
const when = (d: Date) => dualDateTime(d);
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Hotline voicemail: play, download, mark heard, urgent, call back, delete. Owner also edits the box settings. */
export default async function VoicemailPage() {
  const alertSettings = await getSettings();
  const staff = await requireStaff(["owner", "secretary"]);
  await loadWords(); // the page's words in the Owner's words (Settings > Wording, Voicemail page words)
  let box, list;
  try {
    box = await mainBox();
    list = await listVoicemails(); // every box: Main and each extension
    // M64 (Abraham, Nov 27, 2026): the Owner's personal box is Owner only (the Secretary never sees its messages)
    const { hiddenBoxIds } = await import("@/lib/vm-privacy");
    const hiddenBoxes = await hiddenBoxIds(staff);
    list = list.filter((v) => !hiddenBoxes.includes(v.boxId));
  } catch (e) {
    console.error("[voicemail page]", e);
    return (
      <div className="w-full">
        <h1 className="mb-3 text-2xl font-black sm:text-3xl">Voicemail</h1>
        <p className="card p-6 text-muted">Voicemail isn&rsquo;t available yet. It turns on once the database update for voicemail is applied (with the next approved release).</p>
      </div>
    );
  }
  const unheard = list.filter((v) => !v.heardAt).length;
  const hidden = staff.role === "owner" ? await hiddenVoicemails() : [];
  const access = staff.role === "owner" ? { pinSet: await vmPinSet(), lockedUntil: await vmLockedUntil(), log: await recentVmAccess(30) } : null;
  // the lock minutes and tries are Admin settings now (Phone Line 9A item 10, default 15 minutes and 3 tries)
  const vmRules = await vmAccessRules();
  const ACCESS_RESULT: Record<string, string> = { ok: "Signed in", wrong_pin: "Wrong password", locked: `Locked for ${vmRules.lockMinutes} minutes (you were emailed)`, refused_locked: "Refused: locked", no_pin: "Refused: no password set", pin_changed: "Password changed by phone (you were emailed)" };
  const personal = staff.role === "owner" ? await ensurePersonalBoxes() : [];
  const actions = staff.role === "owner" ? await db.select().from(schema.voicemailActions).orderBy(desc(schema.voicemailActions.id)).limit(100) : [];
  const users = new Map((await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers)).map((u) => [u.id, u.name]));
  const boxes = new Map((await db.select({ id: schema.voicemailBoxes.id, name: schema.voicemailBoxes.name, isMain: schema.voicemailBoxes.isMain }).from(schema.voicemailBoxes)).map((b) => [b.id, b]));
  return (
    <div className="w-full">
      <h1 className="mb-1 text-2xl font-black sm:text-3xl">{word("voicemail.title")}</h1>
      <p className="mb-5 text-muted">
        {word("voicemail.intro")} {unheard ? <b>{word("voicemail.newCount", { count: unheard })}</b> : word("voicemail.noNew")}
      </p>
      <p className="mb-5 text-sm text-muted" data-owner-box-private>{OWNER_BOX_PRIVATE_NOTE}</p>

      {!list.length && <p className="card p-6 text-muted">{word("voicemail.empty")}</p>}
      <ul className="space-y-3">
        {list.map((v) => (
          <li key={v.id} data-voicemail={v.id} className={`card p-4 ${v.heardAt ? "" : "border-l-4 border-l-sun"}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 font-bold">
                {v.urgent && <span className="rounded-full bg-[#FFE6E4] px-2 py-0.5 text-xs font-black text-[#C83A2F]">Urgent</span>}
                {!v.heardAt && <span className="rounded-full bg-sun/50 px-2 py-0.5 text-xs font-black">New</span>}
                {v.fromNumber ? formatPhone(v.fromNumber) : "Withheld number"}
                <span className="rounded-full bg-bg px-2 py-0.5 text-xs font-bold" data-voicemail-box>{boxes.get(v.boxId)?.isMain ? "Main voicemail" : boxes.get(v.boxId)?.name ?? "Voicemail"}</span>
                <span className="font-normal text-muted">· {when(v.createdAt)} · {mmss(v.durationSec)}</span>
              </div>
              <div className="flex flex-wrap gap-2 text-sm">
                {v.fromNumber && (
                  <a className="btn-ghost inline-flex items-center gap-1" href={`tel:${v.fromNumber}`}>
                    <Phone className="h-4 w-4" aria-hidden /> Call Back
                  </a>
                )}
                <a className="btn-ghost inline-flex items-center gap-1" href={`/api/admin/voicemail/${v.id}/audio?download=1`}>
                  <Download className="h-4 w-4" aria-hidden /> Download
                </a>
              </div>
            </div>
            <audio controls preload="none" className="mt-3 w-full" src={`/api/admin/voicemail/${v.id}/audio`} />
            {v.note && <p className="mt-2 rounded-lg bg-[#FFF8E1] px-3 py-2 text-sm font-semibold text-[#5C4600]" data-voicemail-note>{v.note}</p>}
            <p className="mt-2 whitespace-pre-line text-[15px]">
              {v.transcription || <span className="text-muted">{v.transcriptionStatus === "pending" ? "Transcription on its way..." : "No transcription."}</span>}
            </p>
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              <form action={setHeardAction.bind(null, v.id, !v.heardAt)}>
                <button className="btn-ghost">{v.heardAt ? word("voicemail.markNew") : word("voicemail.markHeard")}</button>
              </form>
              <form action={setUrgentAction.bind(null, v.id, !v.urgent)}>
                <button className="btn-ghost">{v.urgent ? word("voicemail.notUrgent") : word("voicemail.markUrgent")}</button>
              </form>
              <form action={deleteVoicemailAction.bind(null, v.id)}>
                <ConfirmSubmit message="Delete this voicemail? It will be hidden from this list. The recording is kept, and the Owner can show it again." className="btn-ghost text-[#C83A2F]">Delete</ConfirmSubmit>
              </form>
            </div>
          </li>
        ))}
      </ul>

      {staff.role === "owner" && hidden.length > 0 && (
        <details className="card mt-8 p-5" data-hidden-voicemails>
          <summary className="cursor-pointer font-black">{word("voicemail.deleted", { count: hidden.length })}</summary>
          <p className="mt-2 text-sm text-muted">{word("voicemail.deletedHelp")}</p>
          <ul className="mt-3 space-y-3">
            {hidden.map((v) => (
              <li key={v.id} data-hidden-voicemail={v.id} className="rounded-xl bg-bg p-3 text-sm">
                <div className="font-bold">{v.fromNumber ? formatPhone(v.fromNumber) : "Withheld number"} <span className="font-normal text-muted">· {when(v.createdAt)} · {mmss(v.durationSec)}</span></div>
                <audio controls preload="none" className="mt-2 w-full" src={`/api/admin/voicemail/${v.id}/audio`} />
                {v.transcription && <p className="mt-1 whitespace-pre-line">{v.transcription}</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  <form action={restoreVoicemailAction.bind(null, v.id)}><button className="btn-ghost">Show Again</button></form>
                  <form action={purgeVoicemailAction.bind(null, v.id)}>
                    <ConfirmSubmit message="Delete this voicemail for good? The recording will be gone and can't be brought back." className="btn-ghost text-[#C83A2F]">Delete for Good</ConfirmSubmit>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}

      {access && (
        <section className="card mt-8 p-5" data-vm-access>
          <h2 className="text-lg font-black">{word("voicemail.byPhone")}</h2>
          <p className="mt-1 text-sm text-muted">
            Call the hotline, press 9 for the general voicemail, and while the greeting plays press star 7 4. Calling from your own phone saved in Admin opens your box; from another phone, enter your box number and press pound. Then your box password and pound (the default password until you change it). {vmRules.tries} wrong tries lock the box for {vmRules.lockMinutes} minutes and the Owner is emailed. From the main menu, press 8 for the shared boxes (general voicemail and the extensions).
            {!codeSwitch("vm_call_out", CALL_OUT_LIVE_APPROVED) && <b> Calling back is off until you approve the price.</b>}
          </p>
          <table className="mt-3 w-full text-sm" data-vm-personal-boxes>
            <thead><tr><th className="th">Box</th><th className="th">Box Number</th><th className="th">Password</th><th className="th">New Message Alerts</th><th className="th">Set a New Password</th></tr></thead>
            <tbody>
              {personal.map((b) => (
                <tr key={b.id}><td className="td font-bold">{b.name}</td><td className="td">{b.boxNumber}</td><td className="td">{b.pinHash ? "Changed" : "Default, not changed yet"}{b.lockedUntil && b.lockedUntil > new Date() ? ` · locked until ${when(b.lockedUntil)}` : ""}</td><td className="td">{b.alertsOn ? "On (email)" : "Off"}</td><td className="td"><form action={setBoxPasswordAction.bind(null, b.id)} className="flex gap-2" data-vm-box-password><input name="pin" type="password" inputMode="numeric" pattern="[0-9]{4,8}" required autoComplete="new-password" placeholder="4 to 8 digits" aria-label={`New password for ${b.name}`} className="input w-32 py-1 text-xs" /><button className="btn-ghost text-xs">Save</button></form></td></tr>
              ))}
            </tbody>
          </table>
          <h3 className="mt-5 font-bold">{word("voicemail.actions")}</h3>
          {actions.length ? (
            <table className="mt-2 w-full text-sm" data-vm-actions>
              <thead><tr><th className="th">When</th><th className="th">Who</th><th className="th">Box</th><th className="th">What</th></tr></thead>
              <tbody>
                {actions.map((r) => (
                  <tr key={r.id}><td className="td">{when(r.createdAt)}</td><td className="td">{r.userId ? users.get(r.userId) ?? "Staff" : "Unknown"}</td><td className="td">{r.boxId ? boxes.get(r.boxId)?.name ?? "" : ""}</td><td className={`td ${/wrong|locked/i.test(r.action) ? "font-bold text-[#C83A2F]" : ""}`}>{r.action}{r.voicemailId ? ` (message ${r.voicemailId})` : ""}</td></tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="mt-1 text-sm text-muted">Nothing yet.</p>
          )}
        </section>
      )}

      {staff.role === "owner" && (
        <form action={saveBoxAction} className="card mt-8 grid gap-4 p-5">
          <h2 className="text-lg font-black">{word("voicemail.settings")}</h2>
          <input type="hidden" name="id" value={box.id} />
          <div className="flex items-center gap-2 font-semibold">
            <Segmented name="enabled" defaultOn={box.enabled} ariaLabel="Voicemail on (callers can leave a message)" /> Voicemail on (callers can leave a message)
          </div>
          <div className="block" data-vm-greeting>
            <span className="label">Greeting (Every Box, Approved by Abraham)</span>
            <p className="rounded-lg bg-bg p-3 text-sm">&ldquo;{PROMPTS.vm_greeting.text}&rdquo;</p>
            <p className="mt-1 text-xs text-muted">After the caller presses #: &ldquo;{PROMPTS.vm_options.text.replace(/\n/g, " ")}&rdquo; Pressing 1: &ldquo;{PROMPTS.vm_sent.text}&rdquo; Each extension (2, 4, 5, 6, 8) has its own box with these alert settings copied from here when it is first used.</p>
            <input type="hidden" name="greetingText" value={box.greetingText ?? ""} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex items-center gap-2 font-semibold">
              <Segmented name="transcribe" defaultOn={box.transcribe} ariaLabel="Transcribe messages to text (costs extra on Twilio)" /> Transcribe messages to text (costs extra on Twilio; please ask before turning it on)
            </div>
            <label className="block">
              <span className="label">Longest Message (Seconds)</span>
              <input name="maxLengthSec" type="number" min={10} max={600} defaultValue={box.maxLengthSec} className="input" />
            </label>
          </div>
          <label className="block">
            <span className="label">Text a New-Message Alert to (One Number per Line)</span>
            {!textingActive() && (
              <span data-not-active="voicemail-text" className="mb-1 block rounded-lg bg-[#FFF8E1] px-3 py-2 text-sm text-[#5C4600]">
                <b>{TEXT_ALERTS_NOT_ACTIVE}.</b> Until then every voicemail goes by email with the recording attached. Text alerts start by themselves once texting is approved.
              </span>
            )}
            <textarea aria-label="Text Alerts to These Phones" name="notifySms" defaultValue={box.notifySms.map((p) => formatPhone(p)).join("\n")} rows={2} className="input" />
          </label>
          <label className="block">
            <span className="label">Email a New-Message Alert to (One Email per Line)</span>
            <textarea name="notifyEmail" defaultValue={box.notifyEmail.join("\n")} rows={2} className="input" />
          </label>
          <fieldset className="grid gap-2" data-owner-alerts>
            <legend className="label">Other Alerts to the Same Addresses</legend>
            <div className="flex items-start gap-2 font-semibold">
              <Segmented name="missedCallAlerts" defaultOn={Boolean(alertSettings.missedCallAlerts)} ariaLabel="Missed calls" />
              <span>
                Missed calls
                <span className="block text-sm font-normal text-muted">The caller reached voicemail and hung up without a message, or hung up while the phone was ringing. One alert per call.</span>
              </span>
            </div>
            <div className="flex items-start gap-2 font-semibold">
              <Segmented name="incomingTextEmail" defaultOn={Boolean(alertSettings.incomingTextEmail)} ariaLabel="Email a copy of every text to (845) 415-7585" />
              <span>
                Email a copy of every text to (845) 415-7585
                <span className="block text-sm font-normal text-muted">The sender&rsquo;s number and the full text, with a link to any photo.</span>
              </span>
            </div>
          </fieldset>
          <div className="flex items-start gap-2 font-semibold" data-voicemail-mms>
            <Segmented name="voicemailMms" defaultOn={Boolean(alertSettings.voicemailMms)} ariaLabel="Attach the recording (MP3) to the text alert" />
            <span>
              Attach the recording (MP3) to the text alert
              <span className="block text-sm font-normal text-muted">A text with a recording is a picture/audio message (MMS), which costs more per message than a plain text. Sends once Twilio texting is approved. Long recordings go as a link only.</span>
            </span>
          </div>
          <button className="btn-dark w-fit">{word("voicemail.save")}</button>
        </form>
      )}
    </div>
  );
}
