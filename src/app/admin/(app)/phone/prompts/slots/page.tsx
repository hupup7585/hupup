import RecordingLinksForm from "./RecordingLinksForm";
import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { promptRecordingLink } from "@/lib/signed-link";
import { STATUS_WORDS, slotsWithStatus } from "@/lib/slot-status";
import SlotRow from "./SlotRow";
import AddSlotForm from "./AddSlotForm";
import { SLOT_GROUPS, customSlotList } from "@/lib/custom-slots";
import VoiceSwitches from "./VoiceSwitches";
import MakeRecordingSwitch from "./MakeRecordingSwitch";
import { parseSlotVoices } from "@/lib/slot-voices";
import { PROMPTS } from "@/lib/ivr/prompts";
import { SENSITIVE_SWITCHES } from "@/lib/switch-guard";
// Deep check Nov 30 15:00 C21: written Shabbos on Admin screens (the spoken words stay as recorded)
import { writtenShabbos } from "@/lib/written-shabbos";

export const dynamic = "force-dynamic";
export const metadata = { title: "Recording text list · Hup Up Attractions", robots: { index: false } };

/**
 * Every recording slot's exact text and status (Abraham, Nov 15, 2026), one page: whole lines, pieces of lines with
 * changing parts, numbers, dates, times, letters A to Z and rental names. Owner only.
 */
export default async function SlotsPage({ searchParams }: { searchParams: Promise<{ s?: string; g?: string }> }) {
  await requireOwner("/admin/phone/prompts/slots");
  const sp = await searchParams;
  const slots = await slotsWithStatus();
  const settings = await getSettings();
  const uploads = await db
    .select({ id: schema.promptRecordings.id, key: schema.promptRecordings.promptKey })
    .from(schema.promptRecordings)
    .where(eq(schema.promptRecordings.source, "upload"))
    .orderBy(desc(schema.promptRecordings.id));
  const latest = new Map<string, number>();
  for (const u of uploads) if (!latest.has(u.key)) latest.set(u.key, u.id);
  const count = (st: string) => slots.filter((x) => x.status === st).length;
  const shown = slots.filter((x) => (!sp.s || x.status === sp.s) && (!sp.g || x.group === sp.g));
  const groups = [...new Set(slots.map((x) => x.group))];
  const custom = new Map((await customSlotList()).map((c) => [c.key, c]));
  const names = await (await import("@/lib/slot-names")).slotNameOverrides(); // new plan 3F items 3 and 5
  // New plan 3F item 6: every screen as "extension › screen", in caller order, to pick where a new slot plays
  const { screensInCallerOrder } = await import("@/lib/ivr/screen-order");
  const { screenLabel } = await import("@/lib/ivr/screens");
  const places = screensInCallerOrder().flatMap(([area, ids]) => ids.map((id) => `${area} › ${screenLabel(id)}`));
  const allUploaded = count("uploaded") === slots.length;
  const slotVoices = parseSlotVoices(settings.slotVoices); // M4 alternative: no entry = Default (today)
  // M5 alternative: the newest upload of a slot that failed the automatic check (Owner switch) shows a warning
  const { uploadWarnings } = await import("@/lib/upload-warnings");
  const warnings = await uploadWarnings([...latest.values()]);
  return (
    <div className="w-full">
      <Link href="/admin/phone/prompts" className="text-sm font-bold text-navy underline-offset-2 hover:underline">← Hotline Prompts</Link>
      <h1 className="mb-1 mt-2 text-2xl font-black sm:text-3xl">Recording Text List</h1>
      <p className="mb-4 text-muted">
        Every recording on the hotline, with its exact text. Abraham confirms each text word for word, with every comma, period and exclamation mark. Hark records it in Puck only after that, then uploads it here. A line without a recording keeps playing in the live voice (Puck).
      </p>
      {await (async () => {
        // TTS fallback (Abraham, Dec 2, 2026, 11:54 PM ET): every approved line with no recording plays in the live voice
        const { ttsFallbackList, ttsCounts } = await import("@/lib/tts-fallback");
        const { loadPromptOverrides } = await import("@/lib/ivr/prompts");
        const { retiredSlots } = await import("@/lib/prompt-status");
        const rows = ttsFallbackList(await loadPromptOverrides(), retiredSlots(settings as never));
        const c = ttsCounts(rows);
        const tts = rows.filter((r) => r.state === "tts");
        return (
          <details className="card mb-4 p-4" data-tts-list>
            <summary className="cursor-pointer font-bold">
              Prompts Playing by TTS (No Recording Yet): <span data-tts-count>{c.tts}</span>
            </summary>
            <p className="mt-2 text-sm text-muted" data-tts-counts>
              {c.tts} approved lines play in the live voice (Puck) until their recording is uploaded. {c.recorded} lines have a recording. {c.draft} lines are held because their wording is still a draft{settings.ttsDraftWording ? " (Play Draft Wording by TTS is on, so they play too)" : ""}. Upload a recording to a slot and it plays instead, with no other change.
            </p>
            {tts.length > 0 && (
              <ul className="mt-2 grid gap-1 text-sm" data-tts-rows>
                {tts.map((x) => (
                  <li key={x.key}>
                    <a className="text-navy underline-offset-2 hover:underline" href={`?g=${encodeURIComponent(x.group)}#slot-${encodeURIComponent(x.key)}`}>{writtenShabbos(x.label)}</a> <span className="text-muted">&ldquo;{x.text}&rdquo;</span> <span className="text-xs font-bold">No recording uploaded</span>
                  </li>
                ))}
              </ul>
            )}
          </details>
        );
      })()}
      {await (async () => {
        // Board item 15 (Abraham's 8:41 PM test call, check 1): what a booking call still says in the computer voice
        const { computerVoiceList } = await import("@/lib/computer-voice-list");
        const list = await computerVoiceList();
        return (
          <details className="card mb-4 p-4" data-computer-voice open={list.length > 0 && list.length <= 40}>
            <summary className="cursor-pointer font-bold">
              Still the Computer Voice on a Booking Call: <span data-computer-voice-count>{list.length === 0 ? "None" : `${list.length} Piece${list.length === 1 ? "" : "s"} Still the Computer Voice`}</span>
            </summary>
            <p className="mt-2 text-sm text-muted">Every recording piece the booking path needs (the bounce house, laser tag and paddle boat lists, an item, its price, the date, &ldquo;To book the ...&rdquo;, &ldquo;Successfully added to your cart&rdquo;) that has no recording on the line yet: not uploaded, or uploaded but not put on the line with &ldquo;Use this one&rdquo;. Until it has one, a caller hears that piece in the computer voice. Click a piece to go to its slot.</p>
            {list.length > 0 && (
              <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2" data-computer-voice-list>
                {list.map((x) => (
                  <li key={x.key}>
                    <a className="text-navy underline-offset-2 hover:underline" href={`?g=${encodeURIComponent(x.group)}#slot-${encodeURIComponent(x.key)}`}>{writtenShabbos(x.label)}</a> <span className="text-muted">&ldquo;{x.text}&rdquo;</span>
                  </li>
                ))}
              </ul>
            )}
          </details>
        );
      })()}
      <div className="mb-4 flex flex-wrap gap-2 text-sm" data-slot-counts>
        <a href="?" className="btn-ghost !py-1">All {slots.length}</a>
        {/* Phone audit 18 (Nov 24, 2026): "Recorded" is an optional step (most lines go straight from Confirmed to
            Uploaded), so its filter shows only when a line is in it */}
        {(["waiting", "confirmed", "recorded", "uploaded"] as const).filter((st) => st !== "recorded" || count(st) > 0 || sp.s === st).map((st) => (
          <a key={st} href={`?s=${st}`} className={`btn-ghost !py-1 ${sp.s === st ? "!border-navy" : ""}`}>
            {STATUS_WORDS[st]} {count(st)}
          </a>
        ))}
      </div>
      <VoiceSwitches achird={settings.achirdWholeLine} allUploaded={allUploaded} missing={slots.length - count("uploaded")} google={settings.googleLiveVoice} googleKey={Boolean(process.env.GOOGLE_TTS_API_KEY)} guard={settings.sensitiveSwitchGuard}  phrase={(await import("@/lib/switch-phrase")).shownPhrase("TURN ON GOOGLE VOICE", (settings as Record<string, unknown>).guardPhraseStyle)} />
      {/* M3 alternative (Dec 3, 2026): the Owner's Make Recording switch (paid Google voice; off, with the safety check) */}
      <MakeRecordingSwitch on={settings.makeRecordingOn} googleKey={Boolean(process.env.GOOGLE_TTS_API_KEY)} guard={settings.sensitiveSwitchGuard} label={SENSITIVE_SWITCHES.makeRecordingOn.label} phrase={(await import("@/lib/switch-phrase")).shownPhrase(SENSITIVE_SWITCHES.makeRecordingOn.phrase, (settings as Record<string, unknown>).guardPhraseStyle)} />
      <RecordingLinksForm />
      <AddSlotForm places={places} groups={[...new Set([...SLOT_GROUPS, ...groups])]} slots={slots.map((x) => ({ key: x.key, label: x.label, text: x.text, lookup: custom.get(x.key)?.lookup ?? null }))} />
      <form className="mb-3 flex flex-wrap items-end gap-2">
        {sp.s && <input type="hidden" name="s" value={sp.s} />}
        <label className="block"><span className="label">Group</span>
          <select name="g" defaultValue={sp.g ?? ""} className="input">
            <option value="">Every Group</option>
            {groups.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </label>
        <button className="btn-ghost">Show</button>
        <a className="btn-ghost" href="/admin/phone/prompts/slots/download">Download the List</a>
      </form>
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead><tr><th className="th">Slot</th><th className="th">Exact Text</th><th className="th">Status</th><th className="th">Next Step</th></tr></thead>
          <tbody>
            {shown.map((x) => (
              <SlotRow
                key={x.key}
                slotKey={x.key}
                label={`${x.group} · ${writtenShabbos(names[x.key] ?? x.label)} (${x.key})`}
                text={x.text}
                status={x.status}
                statusWords={STATUS_WORDS[x.status]}
                playing={x.playing}
                liveRecordingId={x.liveRecordingId}
                latestUpload={latest.has(x.key) ? { id: latest.get(x.key)!, url: promptRecordingLink(latest.get(x.key)!) } : null}
                custom={custom.has(x.key) ? { name: x.label, plays: custom.get(x.key)!.plays } : null}
                name={custom.has(x.key) ? undefined : names[x.key] ?? ""}
                builtName={x.label}
                makeOn={settings.makeRecordingOn && Boolean(process.env.GOOGLE_TTS_API_KEY)}
                voice={x.key in PROMPTS ? (slotVoices[x.key] ?? "default") : null}
                uploadWarning={latest.has(x.key) ? (warnings.get(latest.get(x.key)!) ?? null) : null}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
