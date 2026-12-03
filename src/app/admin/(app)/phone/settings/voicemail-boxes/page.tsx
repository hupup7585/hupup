import Link from "next/link";
import { titleCase } from "@/lib/title-case";
import { asc, isNull } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { formatPhone } from "@/lib/phone";
import { trustedMsg } from "@/lib/url-message";
import { PHONE_TIMERS } from "@/lib/ivr/timers";
import { RING_KEY_LABELS } from "@/lib/ivr/routing";
import Segmented from "@/components/Segmented";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { SILENCE_MAX, SILENCE_MIN, VM_KEYS, parseVmBoxRules } from "@/lib/vm-box-rules";
import { addVmBoxAction, removeVmBoxAction, saveVmBoxAction, saveVmKeysAction, undoVmBoxesAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Voicemail Boxes · Hup Up Attractions", robots: { index: false } };

const KEY_NAMES: Record<string, string> = { ...RING_KEY_LABELS, "9": "Main menu 9: Feedback voicemail" };

/**
 * New plan 9C item 20 (Abraham, Dec 2, 2026): every voicemail box in one place. Owner only. Personal staff boxes are
 * kept on the Voicemail page (private). Every default is today's behavior.
 */
export default async function VoicemailBoxesPage({ searchParams }: { searchParams?: Promise<{ m?: string; ms?: string }> }) {
  await requireOwner("/admin/phone/settings/voicemail-boxes");
  const sp = (await searchParams) ?? {};
  const msg = trustedMsg(sp.m, sp.ms);
  const s = (await getSettings()) as Record<string, unknown>;
  const rules = parseVmBoxRules(s.vmBoxRules);
  const boxes = await db.select().from(schema.voicemailBoxes).where(isNull(schema.voicemailBoxes.ownerUserId)).orderBy(asc(schema.voicemailBoxes.id));
  const shown = boxes.filter((b) => !rules.boxes[String(b.id)]?.removed);
  const removed = boxes.filter((b) => rules.boxes[String(b.id)]?.removed);
  const silenceDefault = Number(s.timerVoicemailSilence ?? PHONE_TIMERS.find((t) => t.key === "timerVoicemailSilence")?.default ?? 6);
  const restartsDefault = Number(s.timerVmGreetingRestarts ?? PHONE_TIMERS.find((t) => t.key === "timerVmGreetingRestarts")?.default ?? 3);
  const ownKey = (b: (typeof boxes)[number]) => (b.isMain ? "Main: key 0 and every key without its own box" : b.extensionKey === "directions" ? "Delivery instructions left by callers" : b.extensionKey ? `The box of ${KEY_NAMES[b.extensionKey] ?? `key ${b.extensionKey}`}` : "Added here: choose a key under Keys");
  return (
    <div className="w-full">
      <h1 className="text-2xl font-black sm:text-3xl">Voicemail Boxes</h1>
      <p className="mb-3 mt-1 text-muted">
        Every voicemail box the phone uses. Messages are on the <Link className="font-semibold text-navy underline" href="/admin/voicemail">Voicemail</Link> page. Removing a box only hides it and switches it off: its messages are kept.
      </p>
      <form action={undoVmBoxesAction}>
        <ConfirmSubmit message="Undo the last change on this page? Press again later to step back further." className="btn-ghost px-3 py-1 text-sm" data-vm-boxes-undo>Undo Last Change</ConfirmSubmit>
      </form>
      {msg && <p role="status" className="mt-2 rounded-lg bg-mint/15 p-2 text-sm font-semibold text-[#13895C]" data-vm-boxes-msg>{msg}</p>}

      <form action={saveVmKeysAction} className="card mt-5 grid gap-3 p-5" id="keys" data-vm-keys>
        <h2 className="text-xl font-black">Keys</h2>
        <p className="text-sm text-muted">Which box takes the message for each key. Default: each key&apos;s own box (key 0: Main). A box that is off passes its messages to Main.</p>
        {VM_KEYS.map((k) => (
          <label key={k} className="flex flex-wrap items-center gap-2">
            <span className="w-96 font-semibold">{titleCase(KEY_NAMES[k])}</span>
            <select name={`key-${k}`} defaultValue={String(rules.keys[k] ?? "")} className="input w-72">
              <option value="">Its Own Box (Default)</option>
              {shown.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        ))}
        <p className="text-xs text-muted">Screens that end in a voicemail box are set on Phone screens.</p>
        <button className="btn-dark w-fit">Save Keys</button>
      </form>

      {shown.map((b) => {
        const r = rules.boxes[String(b.id)] ?? {};
        const renamable = !b.extensionKey || b.extensionKey === "directions";
        return (
          <form key={b.id} action={saveVmBoxAction} className="card mt-5 grid gap-4 p-5" id={`box-${b.id}`} data-vm-box={b.id}>
            <input type="hidden" name="id" value={b.id} />
            <h2 className="text-xl font-black">{b.name}</h2>
            <p className="-mt-3 text-sm text-muted">{ownKey(b)}</p>
            {renamable ? (
              <label className="block"><span className="label">Name</span><input name="name" defaultValue={b.name} maxLength={60} className="input" /></label>
            ) : (
              <p className="text-sm text-muted">Named after its line (Phone settings, the line&apos;s name).</p>
            )}
            <div className="flex items-center gap-2 font-semibold"><Segmented name="enabled" defaultOn={b.enabled} ariaLabel={`${b.name} on`} /> On (callers can leave a message here)</div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block"><span className="label">Longest Message (Seconds)</span><input name="maxLengthSec" type="number" min={10} max={600} defaultValue={b.maxLengthSec} className="input" /><span className="mt-1 block text-xs text-muted">From 10 to 600. Default 120.</span></label>
              <label className="block"><span className="label">Silence That Ends the Message (Seconds)</span><input name="silence" type="number" min={SILENCE_MIN} max={SILENCE_MAX} defaultValue={r.silence ?? ""} placeholder={String(silenceDefault)} className="input" /><span className="mt-1 block text-xs text-muted">Blank: the phone timer for every box ({silenceDefault} seconds, Phone timing).</span></label>
              <label className="block"><span className="label">Greeting Restarts After Another Key</span><input name="restarts" type="number" min={0} max={10} defaultValue={r.restarts ?? ""} placeholder={String(restartsDefault)} className="input" /><span className="mt-1 block text-xs text-muted">Blank: the phone timer for every box ({restartsDefault} times, Phone timing). Pound always goes to the tone.</span></label>
            </div>
            <div className="flex items-center gap-2 font-semibold"><Segmented name="transcribe" defaultOn={b.transcribe} ariaLabel={`${b.name} transcription`} /> Transcribe messages to text (costs extra on Twilio; please ask before turning it on)</div>
            <fieldset className="grid gap-2 sm:grid-cols-2">
              <legend className="label">Greeting (A Recording Slot Name; Blank = Today&apos;s Rule)</legend>
              {([["greetOpen", "While the Office Is Open"], ["greetAfter", "After Hours"], ["greetShabbos", "Shabbos"], ["greetYomTov", "Yom Tov"]] as const).map(([f, label]) => (
                <label key={f} className="block"><span className="text-sm font-semibold">{label}</span><input name={f} defaultValue={r[f] ?? ""} className="input font-mono" placeholder="today's greeting" /></label>
              ))}
              <p className="text-xs text-muted sm:col-span-2">Today&apos;s rule: key 9 has the feedback greeting; the other boxes have the standard greeting while the office is open and the office-closed greeting after hours. On Shabbos and Yom Tov the phone plays the closed message (Hours page) before the tone.</p>
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block"><span className="label">Text a New-Message Alert to (One Number per Line)</span><textarea name="notifySms" rows={3} defaultValue={b.notifySms.map((p) => formatPhone(p)).join("\n")} className="input" /></label>
              <label className="block"><span className="label">Email a New-Message Alert to (One Address per Line)</span><textarea name="notifyEmail" rows={3} defaultValue={b.notifyEmail.join("\n")} className="input" /></label>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex items-center gap-2 text-sm font-semibold"><Segmented name="mp3Email" defaultOn={r.mp3Email !== false} ariaLabel={`${b.name} MP3 on alert emails`} /> MP3 attached to alert emails (default on)</div>
              <div className="text-sm">
                <div className="flex items-center gap-2 font-semibold"><input type="hidden" name="reviewShown" value="1" /><Segmented name="review" defaultOn={r.review !== false} ariaLabel={`${b.name} review before sending`} /> Review Before Sending (Default On)</div>
                <p className="text-gray-600">On, as decided: after pound the caller can send, listen or record again. Off: pound sends the message right away.</p>
              </div>
              <label className="block text-sm">
                <span className="font-semibold">MP3 in Alert Texts</span>
                <select name="mp3Text" defaultValue={r.mp3Text === true ? "on" : r.mp3Text === false ? "off" : ""} className="input">
                  <option value="">As the Switch for Every Box (Default; {s.voicemailMms ? "On" : "Off"} Now)</option>
                  <option value="on">On for This Box (Costs More per Text)</option>
                  <option value="off">Off for This Box</option>
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button className="btn-dark w-fit">Save {b.name}</button>
            </div>
          </form>
        );
      })}

      <section className="card mt-5 grid gap-3 p-5" id="add">
        <h2 className="text-xl font-black">Add or Remove a Box</h2>
        <form action={addVmBoxAction} className="flex flex-wrap items-center gap-2">
          <input name="name" maxLength={60} required placeholder="New box name" aria-label="New box name" className="input w-72" />
          <button className="btn-ghost px-3 py-1 text-sm">Add Box</button>
        </form>
        <ul className="grid gap-1 text-sm">
          {shown.filter((b) => !b.isMain && b.extensionKey !== "directions").map((b) => (
            <li key={b.id}>
              <form action={removeVmBoxAction}>
                <input type="hidden" name="id" value={b.id} />
                <ConfirmSubmit message={`Remove "${b.name}" from the list? It is switched off; its messages are kept.`} className="btn-ghost px-3 py-1 text-sm text-coral">Remove {b.name}</ConfirmSubmit>
              </form>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">The Main box and the delivery instructions box are used by the phone itself, so they can be switched off but not removed.</p>
        {removed.length > 0 && (
          <div data-vm-removed>
            <h3 className="mt-2 font-bold">Removed Boxes</h3>
            {removed.map((b) => (
              <form key={b.id} action={removeVmBoxAction} className="flex items-center gap-2 text-sm">
                <input type="hidden" name="id" value={b.id} />
                <input type="hidden" name="bringBack" value="1" />
                <span>{b.name}</span>
                <button className="btn-ghost px-3 py-1 text-sm">Bring Back</button>
              </form>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
