import Link from "next/link";
import { promptsAccess } from "@/lib/prompt-drafters";
import { PROMPTS, loadPromptOverrides, promptArea, promptRecordable, type PromptDef, type PromptKey } from "@/lib/ivr/prompts";
import { db, schema } from "@/lib/db";
import { config } from "@/lib/config";
import { promptRecordingLink } from "@/lib/signed-link";
import { googleTtsReady, recordingKeysFor, recordingsByKey } from "@/lib/prompt-recordings";
import { allVersions } from "@/lib/prompt-versions";
import { lineStatus, retiredSlots } from "@/lib/prompt-status";
import { getSettings } from "@/lib/settings";
import { inboxWhen } from "@/lib/inbox-format";
import PromptEditor, { type RecordingView } from "./PromptEditor";
import VoiceSamples from "./VoiceSamples";
import { VOICE_SAMPLE_TEXT, voiceSamples } from "@/lib/voice-samples";
// Deep check Nov 30 15:00 C21: written Shabbos on Admin screens (the spoken words stay as recorded)
import { writtenShabbos } from "@/lib/written-shabbos";

export const metadata = { title: "Hotline prompts · Hup Up Attractions" };
export const dynamic = "force-dynamic";

/** The order of the extension filter (anything new falls into "Other" automatically). */
const AREA_ORDER = [
  "Main menu",
  "Key 1: Bookings",
  "Key 2: Instructions",
  "Key 6: Learn about our rentals",
  "Keys 0, 3, 4, 5 and Schools: ringing staff",
  "Key 8: Catalog",
  "Voicemail (every box) and Key 9",
  "Wrong key, hold and timeouts",
  "Texts and emails",
  "Other",
];

/**
 * Every line the phone system says, and every text and email it sends (Abraham, Nov 13, 2026). Owner only. Lines come
 * straight from the prompt list, so any new line appears here automatically.
 */
export default async function PromptsPage({ searchParams }: { searchParams: Promise<{ area?: string; q?: string }> }) {
  // M1 alternative (Dec 3, 2026): a Secretary let in by the Owner's switch sees drafts only
  const { draftOnly } = await promptsAccess();
  const { area, q } = await searchParams;
  const [rows, overrides, recs, versions, users] = await Promise.all([
    db.select().from(schema.voicePrompts),
    loadPromptOverrides(),
    recordingsByKey(),
    allVersions(),
    db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers),
  ]);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const who = (id: number | null | undefined) => (id ? (users.find((u) => u.id === id)?.name ?? "Staff") : "Owner");
  const ttsReady = googleTtsReady();
  const view = (r: { id: number; source: string; fileName: string; createdAt: Date; wording: string | null }): RecordingView => ({
    id: r.id,
    source: r.source as "upload" | "google",
    fileName: r.fileName,
    createdAt: inboxWhen(r.createdAt),
    wording: r.wording,
    src: promptRecordingLink(r.id),
  });
  const term = q?.trim().toLowerCase() ?? "";
  const retired = retiredSlots((await getSettings()) as unknown as Record<string, unknown>); // PH-09
  const lines = (Object.entries(PROMPTS) as [PromptKey, PromptDef][])
    .map(([key, def]) => {
      const row = byKey.get(key);
      const live = row?.text?.trim() || def.text;
      const mine = versions.filter((v) => v.promptKey === key);
      const draft = mine.find((v) => v.status === "draft") ?? null;
      const liveV = mine.find((v) => v.status === "live");
      const changed = liveV
        ? { when: inboxWhen(liveV.approvedAt ?? liveV.createdAt), by: who(liveV.approvedBy ?? liveV.createdBy) }
        : row?.text
          ? { when: inboxWhen(row.updatedAt), by: who(row.updatedBy) }
          : null;
      return { key, def, area: promptArea(def.group), live, draft, mine, changed, st: lineStatus(key, overrides, retired), row };
    })
    .filter((l) => (!area || l.area === area) && (!term || `${l.def.label} ${l.live} ${l.draft?.text ?? ""} ${l.key}`.toLowerCase().includes(term)));
  const areas = AREA_ORDER.filter((a) => a !== "Other" || Object.values(PROMPTS).some((d) => promptArea((d as PromptDef).group) === "Other"));
  const samples = (await voiceSamples()).map((x) => ({ voice: x.voice, fileName: x.fileName, src: x.recording ? promptRecordingLink(x.recording.id) : null }));
  const waiting = lines.filter((l) => l.draft || l.st.status === "Waiting for approval").length;
  const link = (a?: string) => `/admin/phone/prompts${a || term ? `?${new URLSearchParams({ ...(a ? { area: a } : {}), ...(term ? { q: term } : {}) })}` : ""}`;
  return (
    <div className="w-full">
      <h1 className="text-2xl font-black sm:text-3xl">Hotline Prompts</h1>
      <p className="mb-3 mt-1 text-muted">
        Every line the phone system says, and every text and email it sends. Voice: <b className="text-navy">{config.voice().replace(/^Google\./, "")}</b>. Edit saves a
        draft waiting for your approval; the live line keeps playing until you approve it. Every version is kept.
      </p>
      {draftOnly && (
        <p className="card mb-3 border-l-4 border-sky p-3 text-sm" data-draft-only>
          You can save new wording as a draft. Only the Owner approves a draft and makes it live; the live line keeps playing until then.
        </p>
      )}
      {!draftOnly && <a href="/admin/phone/prompts/slots" className="btn-dark mb-3 inline-flex" data-slots-link>Recording text list: confirm each text, then Hark records and uploads it</a>}
      <form action="/admin/phone/prompts" className="card mb-3 flex flex-wrap gap-2 p-3" data-prompt-search>
        {area && <input type="hidden" name="area" value={area} />}
        <input name="q" defaultValue={q ?? ""} className="input min-w-0 flex-1" placeholder="Search the wording" aria-label="Search the wording" />
        <button className="btn-dark">Search</button>
      </form>
      <nav className="mb-4 flex flex-wrap gap-2" aria-label="Filter by extension" data-prompt-filter>
        <Link href={link()} className={`pill rounded-full border text-sm font-semibold ${!area ? "border-navy bg-navy text-white" : "border-line bg-white"}`}>
          All
        </Link>
        {areas.map((a) => (
          <Link key={a} href={link(a)} className={`pill rounded-full border text-sm font-semibold ${area === a ? "border-navy bg-navy text-white" : "border-line bg-white"}`}>
            {a}
          </Link>
        ))}
      </nav>
      <p className="mb-4 text-sm text-muted">
        {lines.length} line{lines.length === 1 ? "" : "s"}
        {waiting > 0 && <> · <b className="text-coral-dark">{waiting} waiting for approval</b></>}
        . Words in {"{braces}"} change on each call (names, emails, dates, totals) and always use the live Google voice.
      </p>
      {/* Board item 34 Admin side (Nov 30, 2026): every line waiting for the Owner's OK, with its words, at the top */}
      {waiting > 0 && !term && (
        <section className="card mb-5 border-l-4 border-coral p-4" data-waiting-approval>
          <h2 className="font-bold">Waiting for Your Approval</h2>
          <p className="mb-2 text-sm text-muted">These lines never play on the phone until you approve them. Words in {"{braces}"} are filled in on each call.</p>
          <ul className="grid gap-2 text-sm">
            {lines
              .filter((l) => l.draft || l.st.status === "Waiting for approval")
              .map((l) => (
                <li key={l.key} data-waiting-line={l.key}>
                  <Link className="font-semibold text-navy underline" href={`/admin/phone/prompts?q=${encodeURIComponent(l.key)}`}>{writtenShabbos(l.def.label)}</Link>
                  {(l.def.vars ?? []).length > 0 && <span className="text-muted"> · changing parts {(l.def.vars ?? []).map((v) => `{${v}}`).join(" ")}</span>}
                  <span className="block whitespace-pre-wrap">&ldquo;{l.draft?.text ?? l.live}&rdquo;</span>
                </li>
              ))}
          </ul>
        </section>
      )}
      {!ttsReady && (
        <p className="card mb-5 border-l-4 border-sun p-4 text-sm">
          <b>Google voice recordings: Not active yet.</b> Play buttons and new recordings on approval need Google Text-to-Speech (a Google Cloud billing account and
          GOOGLE_TTS_API_KEY). Until then the phone speaks the same Google voice live.
        </p>
      )}
      {!draftOnly && (!area || area === "Main menu") && !term && <VoiceSamples text={VOICE_SAMPLE_TEXT} samples={samples} ttsReady={ttsReady} liveVoice={config.voice().replace(/^Google\./, "")} />}
      {areas
        .map((a) => [a, lines.filter((l) => l.area === a)] as const)
        .filter(([, ls]) => ls.length)
        .map(([a, ls]) => (
          <section key={a} className="card mb-5 p-5" data-prompt-area={a}>
            <h2 className="mb-3 text-lg font-bold">{a}</h2>
            <div className="space-y-4">
              {ls.map((l) => {
                const all = recordingKeysFor(l.key).flatMap((k) => recs.get(k) ?? []).map(view); // + uploads on an earlier line (laser parts)
                return (
                  <PromptEditor
                    key={l.key}
                    promptKey={l.key}
                    label={writtenShabbos(l.def.label)}
                    where={l.def.group}
                    defaultText={l.def.text}
                    live={l.live}
                    vars={l.def.vars ?? []}
                    message={Boolean(l.def.message)}
                    status={l.st.status}
                    reason={l.st.reason ?? null}
                    codePending={Boolean(l.def.pending && !l.row?.approvedAt)}
                    changed={l.changed}
                    draft={l.draft ? { id: l.draft.id, text: l.draft.text, when: inboxWhen(l.draft.createdAt), by: who(l.draft.createdBy) } : null}
                    versions={l.mine
                      .filter((v) => v.status !== "draft")
                      .map((v) => ({ id: v.id, text: v.text, status: v.status, when: inboxWhen(v.approvedAt ?? v.createdAt), by: v.note === "Original wording" ? "Original" : who(v.approvedBy ?? v.createdBy), note: v.note }))}
                    recordable={promptRecordable(l.key)}
                    activeId={l.row?.recordingId ?? null}
                    uploads={all.filter((r) => r.source === "upload")}
                    google={all.find((r) => r.source === "google" && r.wording === l.live) ?? null}
                    ttsReady={ttsReady}
                    draftOnly={draftOnly}
                  />
                );
              })}
            </div>
          </section>
        ))}
      {lines.length === 0 && <p className="card p-6 text-center text-muted">No lines match.</p>}
      <section className="card mb-5 p-5 text-sm" data-prompt-elsewhere>
        <h2 className="mb-2 text-lg font-bold">Spoken From Other Pages</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Rental names, categories and what the phone says for &ldquo;hear description&rdquo;: <Link className="underline" href="/admin/catalog">Catalog</Link>.
          </li>
          <li>
            Key 7 hours: read from <Link className="underline" href="/admin/holidays">Business Hours &amp; Holidays</Link> (the same lines as the website).
          </li>
          <li>
            Extension names, and an extension&apos;s own staff announcement if you set one: <Link className="underline" href="/admin/phone/settings">Phone Settings</Link>.
          </li>
        </ul>
      </section>
    </div>
  );
}
