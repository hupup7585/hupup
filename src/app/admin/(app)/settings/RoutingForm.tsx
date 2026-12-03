"use client";

import { useActionState, useState } from "react";
import { saveRoutingAction, undoRoutingAction } from "./routing-actions";
import { RING_KEY_DEFAULT_NAMES, staffAnnouncement, type RingKey } from "@/lib/ivr/routing";
import Segmented from "@/components/Segmented";

/** One main-menu key's ring list: numbers, order or all at once, and the press-1 accept step. */
export default function RoutingForm({
  ringKey,
  initial,
  summary,
}: {
  ringKey: RingKey;
  initial: { targets: string; mode: string; accept: boolean; name?: string; attempts?: string; afterHours?: boolean; announce?: string; erevToSummer?: string; afterFrom?: string; afterTo?: string; erevTo?: string; erevBefore?: string; number?: string; lineOn?: boolean; fallback?: string; showHotline?: boolean };
  summary: string;
}) {
  const [state, action, pending] = useActionState(saveRoutingAction, null);
  const [name, setName] = useState(initial.name ?? "");
  const [announce, setAnnounce] = useState(initial.announce ?? "");
  const [number, setNumber] = useState(initial.number ?? "");
  return (
    <form action={action} className="grid gap-4" data-ring-key={ringKey}>
      <input type="hidden" name="ringKey" value={ringKey} />
      <p className="rounded-lg bg-bg p-3 text-sm font-semibold" data-route-summary>{summary}</p>
      {/* New plan 9C item 21 (Abraham, Dec 2, 2026): the line on or off, its extension number, what an empty list does and
          which number staff phones show; every default is today's */}
      <div className="grid gap-4 sm:grid-cols-2" data-line-extra={ringKey}>
        <div className="flex items-center gap-2 font-semibold">
          <Segmented name="lineOn" defaultOn={initial.lineOn !== false} ariaLabel="This line rings staff" /> This line rings staff (off: callers go straight to its voicemail)
        </div>
        <label className="block">
          <span className="label">Extension Number (Staff Hear It; Blank = No Number)</span>
          <input name="number" value={number} onChange={(e) => setNumber(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" className="input" />
          <span className="mt-1 block text-xs text-muted">The key callers press is set on Phone screens.</span>
        </label>
        {ringKey !== "0" && (
          <label className="block">
            <span className="label">When the List Is Empty</span>
            <select name="fallback" defaultValue={initial.fallback === "voicemail" ? "voicemail" : "operator"} className="input">
              <option value="operator">Ring the Operator List (Default)</option>
              <option value="voicemail">Go Straight to This Line&apos;s Voicemail</option>
            </select>
          </label>
        )}
        <div className="flex items-center gap-2 font-semibold">
          <Segmented name="showHotline" defaultOn={Boolean(initial.showHotline)} ariaLabel="Staff phones show the hotline number" /> Staff phones show the hotline number (off: the caller&rsquo;s own number, as today; with hold music or several phones at once it is always the hotline number)
        </div>
      </div>
      <label className="block">
        <span className="label">Extension Name (Staff Hear It When They Answer)</span>
        <input name="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className="input" placeholder={RING_KEY_DEFAULT_NAMES[ringKey]} />
      </label>
      <label className="block">
        <span className="label">What staff hear when they answer (leave empty for the standard announcement)</span>
        <textarea name="announce" value={announce} onChange={(e) => setAnnounce(e.target.value)} rows={2} maxLength={300} className="input" placeholder={staffAnnouncement(ringKey, name.trim() || RING_KEY_DEFAULT_NAMES[ringKey], undefined, undefined, number)} />
        <span className="mt-1 block text-sm" data-announcement>
          Staff hear: &ldquo;{staffAnnouncement(ringKey, name.trim() || RING_KEY_DEFAULT_NAMES[ringKey], announce, undefined, number)}&rdquo;
        </span>
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="label">Times to Ring the List Before Voicemail</span>
          <select name="attempts" defaultValue={initial.attempts || "3"} className="input">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center gap-2 font-semibold">
          <Segmented name="afterHours" defaultOn={Boolean(initial.afterHours)} ariaLabel="Ring after the office closes too" />
          Ring after the office closes too
        </div>
      </div>
      <fieldset className="grid gap-3 rounded-xl border border-line p-3 sm:grid-cols-4" data-after-hours-window>
        <legend className="px-1 text-sm font-semibold">After-hours ringing times, Eastern time (only when the box above is ticked)</legend>
        <label className="block">
          <span className="label">From</span>
          <input type="time" name="afterFrom" defaultValue={initial.afterFrom ?? ""} className="input" />
        </label>
        <label className="block">
          <span className="label">Until</span>
          <input type="time" name="afterTo" defaultValue={initial.afterTo ?? ""} className="input" />
        </label>
        <label className="block">
          <span className="label">Friday and Erev Yom Tov Until (Winter)</span>
          <input type="time" name="erevTo" defaultValue={initial.erevTo ?? ""} className="input" />
        </label>
        <label className="block">
          <span className="label">Friday and Erev Yom Tov Until (Summer)</span>
          <input type="time" name="erevToSummer" defaultValue={initial.erevToSummer ?? ""} className="input" />
        </label>
        <label className="block">
          <span className="label">Stop This Many Minutes Before Candle Lighting</span>
          <input type="number" name="erevBefore" min={0} max={240} defaultValue={initial.erevBefore ?? "0"} className="input" />
        </label>
        <p className="text-xs text-muted sm:col-span-4">
          Leave From and Until empty to ring the whole time the office is closed. A window may go past midnight, for example from 8:00 PM until 2:00 AM. On Friday and Erev Yom Tov the line stops at whichever comes first: the Friday time for the season (winter or summer, by daylight saving time) or the minutes before candle lighting. It never rings after candle lighting. Example for delivery and pickup: from 8:00 AM until 10:30 PM; Friday until 3:00 PM in winter and 4:00 PM in summer, or 90 minutes before candle lighting if that is earlier.
        </p>
      </fieldset>
      <p className="text-xs text-muted">Shabbos and Yom Tov: nothing rings; callers go to this line&rsquo;s voicemail.</p>
      <label className="block">
        <span className="label">Numbers to ring, one per line: Name | phone | seconds to ring (5 to 60), up to 20 numbers</span>
        <textarea name="targets" rows={3} defaultValue={initial.targets} className="input font-mono text-sm" placeholder={"Sara office phone | (845) 555-0123 | 20\nMoshe mobile | (845) 555-0145 | 15"} />
        <span className="mt-1 block text-xs text-muted" data-ring-example>
          Example: <code>Sara office phone | (845) 555-0123 | 20</code> rings Sara for 20 seconds. Use each person&rsquo;s own phone, never the hotline (845) 415-7585 or the public number (845) 777-7585 (both lead back into the phone menu).
        </span>
        <span className="mt-1 block text-xs text-muted">
          {ringKey === "0"
            ? "If this list is empty, no one is rung: callers go to the general voicemail (the greeting, then the tone). The same happens when the office is closed or no one answers."
            : "Leave empty to ring the operator list (key 0), or what you chose above."}
          {" "}All at the same time rings at most 10 phones in one call (the phone company&rsquo;s limit).
        </span>
      </label>
      <fieldset className="flex flex-wrap gap-4">
        <label className="flex items-center gap-2 font-semibold"><input type="radio" name="mode" value="sequential" defaultChecked={initial.mode !== "simultaneous" && initial.mode !== "staggered"} /> One After Another (In This Order)</label>
        <label className="flex items-center gap-2 font-semibold"><input type="radio" name="mode" value="simultaneous" defaultChecked={initial.mode === "simultaneous"} /> All at the Same Time (First to Accept)</label>
        <label className="flex items-center gap-2 font-semibold"><input type="radio" name="mode" value="staggered" defaultChecked={initial.mode === "staggered"} /> Ring Later Phones Later (Adds One Phone Each Step)</label>
      </fieldset>
      <div className="flex items-center gap-2 font-semibold">
        <Segmented name="accept" defaultOn={initial.accept} ariaLabel="Person answering must press 1 to accept" /> Person answering must press 1 to accept (so a personal voicemail never takes the call). If they press 2 or don&rsquo;t answer, the next number rings, then this extension&rsquo;s voicemail.
      </div>
      <div className="flex items-center gap-3">
        <button className="btn-dark" disabled={pending}>{pending ? "Saving..." : "Save"}</button>
        <button formAction={undoRoutingAction} className="btn-ghost px-3 py-1 text-sm" data-ring-undo={ringKey}>Undo Last Change</button>
        {state?.message && <span role="status" className={`text-sm font-semibold ${state.ok ? "text-[#13895C]" : "text-[#C83A2F]"}`}>{state.message}</span>}
      </div>
    </form>
  );
}
