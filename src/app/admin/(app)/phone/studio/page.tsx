import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { STUDIO_OFF, filesNotInSlot, listProjects, listStudioFiles, studioOn } from "@/lib/studio/store";
import { LIST_STATUS_LABEL, filterList, fullRecordingList, type ListStatus } from "@/lib/studio/full-list";
import { StudioEditor, type StudioExtras } from "./StudioEditor";
import { FileRow } from "./FileRow";
import { StudioSwitches } from "./StudioSwitches";
import { HallKeysEditor, MarkListMade, ScheduleEditor } from "./StudioTabs";

export const metadata = { title: "Recording Studio | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/**
 * Recording Studio (Abraham, Dec 4, 2026), Owner only, behind the switch recordingStudio (Off until every test passes).
 * Editing runs in the browser; files are saved as new versions; a file saved into a slot waits there as Uploaded and
 * callers hear it only after Use This One.
 */
const TABS = [
  ["editor", "Editor"],
  ["list", "Full Recording List"],
  ["files", "Files"],
  ["projects", "Projects"],
  ["schedule", "Schedule"],
  ["hangups", "Hang-Ups"],
  ["halls", "Halls"],
  ["phone", "Record by Phone"],
] as const;
type Tab = (typeof TABS)[number][0];
const PER_PAGE = 100;

type SP = { days?: string; tab?: string; q?: string; status?: string; kind?: string; group?: string; page?: string; file?: string; rec?: string; slot?: string; project?: string };

export default async function StudioPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireOwner("/admin/phone/studio");
  const sp = await searchParams;
  const st0 = (await getSettings()) as unknown as Record<string, unknown>;
  const on = studioOn(st0);
  const { SENSITIVE_SWITCHES } = await import("@/lib/switch-guard");
  const { PHONE_RECORD_PRICE } = await import("@/lib/studio/phone-record");
  const phrase = (await import("@/lib/switch-phrase")).shownPhrase(SENSITIVE_SWITCHES.studioPhoneRecordOn.phrase, st0.guardPhraseStyle);
  const sw = (key: string, label: string, help: string, cost?: string) => ({ key, label, help, on: st0[key] === true, ...(cost ? { cost } : {}) });
  const switches = [
    sw("recordingStudio", "Recording Studio", "Opens the studio tabs below. The phone line is the same either way."),
    sw("studioScheduleOn", "Scheduled Recordings", "Lines play their scheduled recording on the days in the Schedule tab."),
    sw("studioEmailApproveOn", "Approve Words by Email", "Send for Approval emails you the words with a Confirm link (free, through Resend)."),
    sw("studioEmailUseButtonOn", "Use This One Button in the Email", "Adds a Use This One link for a clip already saved into a slot."),
    sw("hallStableKeysOn", "Each Hall Keeps Its Key Number", "The phone hall list uses the saved key numbers in the Halls tab."),
    sw("studioPhoneRecordOn", "Record by Phone", "Call in, enter the PIN and record a new file.", PHONE_RECORD_PRICE),
  ];
  const tab: Tab = TABS.find(([k]) => k === sp.tab)?.[0] ?? "editor";
  return (
    <div className="w-full bg-white text-navy" data-recording-studio>
      <h1 className="text-2xl font-black sm:text-3xl">Recording Studio</h1>
      <p className="mb-4 mt-1 text-muted">
        Edit phone recordings: open a line&rsquo;s recording, a waiting upload or a new file, edit it, hear it as a caller hears it, and save it as a new file or into a slot. The original is never
        changed. A file saved into a slot waits there as Uploaded: callers hear it only after you press Use This One.
      </p>
      <StudioSwitches switches={on ? switches : switches.slice(0, 1)} guard={st0.sensitiveSwitchGuard === true} phrase={phrase} phoneLabel={SENSITIVE_SWITCHES.studioPhoneRecordOn.label} />
      {!on ? (
        <section className="card p-5" data-studio-off>
          <p className="font-semibold">{STUDIO_OFF}</p>
          <p className="mt-1 text-sm text-muted">It stays off until every Recording Studio test passes. The phone line is the same either way.</p>
        </section>
      ) : (
        <>
          <nav className="mb-4 flex flex-wrap gap-2" aria-label="Recording Studio">
            {TABS.map(([k, label]) => (
              <Link key={k} href={{ pathname: "/admin/phone/studio", query: { tab: k } }} className={`min-h-11 ${k === tab ? "btn-dark" : "btn-ghost"}`} aria-current={k === tab ? "page" : undefined}>
                {label}
              </Link>
            ))}
          </nav>
          {tab === "editor" && <EditorTab sp={sp} />}
          {tab === "list" && <ListTab sp={sp} />}
          {tab === "files" && <FilesTab />}
          {tab === "projects" && <ProjectsTab />}
          {tab === "schedule" && <ScheduleTab />}
          {tab === "hangups" && <HangupsTab sp={sp} />}
          {tab === "halls" && <HallsTab />}
          {tab === "phone" && <PhoneTab />}
        </>
      )}
    </div>
  );
}

async function EditorTab({ sp }: { sp: SP }) {
  const rows = await fullRecordingList();
  const slots = rows.map((r) => ({ key: r.key, label: r.label, text: r.text, confirmed: r.confirmed, liveId: r.liveId, waiting: r.waiting.map((w) => w.id) }));
  const files = (await listStudioFiles()).slice(0, 300).map((f) => ({ id: f.id, name: f.name, voice: f.voice, text: f.text, textStatus: f.textStatus, seconds: f.seconds }));
  const projects = (await listProjects()).map((p) => ({ id: p.id, name: p.name }));
  const num = (v?: string) => (v && /^\d{1,9}$/.test(v) ? Number(v) : null);
  return <StudioEditor slots={slots} files={files} projects={projects} open={{ file: num(sp.file), rec: num(sp.rec), slot: sp.slot ?? null, project: num(sp.project) }} extras={await studioExtras()} />;
}

/** What the editor's panels need: voice samples, Puck speed, templates, whether Make from Text may run, music, screens. */
async function studioExtras(): Promise<StudioExtras> {
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const samples = Object.fromEntries(
    (await (await import("@/lib/voice-samples")).voiceSamples()).filter((v) => v.recording).map((v) => [v.voice, v.recording!.id]),
  );
  const { cleanTemplates, PUCK_SPEED_DEFAULT } = await import("@/lib/studio/text");
  let templates: ReturnType<typeof cleanTemplates> = [];
  try { templates = cleanTemplates(JSON.parse(String(st.studioTemplates || "[]"))); } catch { templates = []; }
  const speed = Number(st.studioPuckSpeed);
  const { googleTtsReady } = await import("@/lib/prompt-recordings");
  const { db, schema } = await import("@/lib/db");
  const { and, eq, isNull } = await import("drizzle-orm");
  const tracks = await db.select({ id: schema.musicTracks.id, name: schema.musicTracks.name }).from(schema.musicTracks).where(and(eq(schema.musicTracks.complete, true), isNull(schema.musicTracks.trashedAt)));
  const musicFiles = (await listStudioFiles()).filter((f) => f.source === "music");
  const { LIVE_PREVIEW_SCREENS } = await import("@/lib/ivr/screen-preview");
  const { screenLabel } = await import("@/lib/ivr/screens");
  return {
    samples,
    puckSpeed: Number.isInteger(speed) && speed >= 50 && speed <= 200 ? speed : PUCK_SPEED_DEFAULT,
    templates,
    ttsOn: st.makeRecordingOn === true && googleTtsReady(),
    music: [...tracks.map((t) => ({ key: `t${t.id}`, name: `${t.name} (Hold Song)`, url: `/api/admin/studio/music/${t.id}` })), ...musicFiles.map((f) => ({ key: `f${f.id}`, name: f.name, url: `/api/admin/studio/file/${f.id}` }))],
    screens: LIVE_PREVIEW_SCREENS.map((id) => ({ id, label: screenLabel(id) })),
    emailApproveOn: st.studioEmailApproveOn === true,
  };
}

async function ListTab({ sp }: { sp: SP }) {
  const all = await fullRecordingList();
  const status = (Object.keys(LIST_STATUS_LABEL) as ListStatus[]).find((s) => s === sp.status) ?? "";
  const kinds = [...new Set(all.map((r) => r.kind))].sort();
  const groups = [...new Set(all.map((r) => r.group))].sort();
  const f = { q: sp.q ?? "", status, kind: kinds.includes(sp.kind ?? "") ? sp.kind! : "", group: groups.includes(sp.group ?? "") ? sp.group! : "" };
  const rows = filterList(all, f);
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Number(sp.page) || 1));
  const shown = rows.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const counts = Object.fromEntries((Object.keys(LIST_STATUS_LABEL) as ListStatus[]).map((s) => [s, all.filter((r) => r.status === s).length]));
  const query = (extra: Record<string, string>) => ({ tab: "list", ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), ...extra });
  const date = (d: Date | null) => (d ? d.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" }) : "—");
  return (
    <section data-full-recording-list>
      <h2 className="mb-2 text-xl font-black">Full Recording List</h2>
      <p className="mb-3 text-sm text-muted">
        {all.length} slots. {(Object.keys(LIST_STATUS_LABEL) as ListStatus[]).map((s) => `${LIST_STATUS_LABEL[s]}: ${counts[s]}`).join(" · ")}
      </p>
      <form className="mb-3 grid gap-2 sm:grid-cols-5" method="get">
        <input type="hidden" name="tab" value="list" />
        <label className="grid gap-1 text-sm font-semibold sm:col-span-2">Search
          <input className="input min-h-11" name="q" defaultValue={f.q} placeholder="Slot, name, words or file" />
        </label>
        <label className="grid gap-1 text-sm font-semibold">Status
          <select className="input min-h-11" name="status" defaultValue={f.status}>
            <option value="">All</option>
            {(Object.keys(LIST_STATUS_LABEL) as ListStatus[]).map((s) => <option key={s} value={s}>{LIST_STATUS_LABEL[s]}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-semibold">Kind
          <select className="input min-h-11" name="kind" defaultValue={f.kind}>
            <option value="">All</option>
            {kinds.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-semibold">Group
          <select className="input min-h-11" name="group" defaultValue={f.group}>
            <option value="">All</option>
            {groups.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap gap-2 sm:col-span-5">
          <button className="btn min-h-11" type="submit">Show</button>
          <a className="btn-ghost min-h-11" href={`/api/admin/studio/list.csv?${new URLSearchParams(Object.entries(f).filter(([, v]) => v))}`}>Download CSV (for Google Sheets)</a>
        </div>
      </form>
      <p className="mb-2 text-sm text-muted">{rows.length} shown{pages > 1 ? `, page ${page} of ${pages}` : ""}.</p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b">
              <th className="p-2">Slot</th><th className="p-2">Text</th><th className="p-2">Status</th><th className="p-2">Live File</th><th className="p-2">Waiting</th>
              <th className="p-2">Voice</th><th className="p-2">Speed</th><th className="p-2">Length</th><th className="p-2">Date</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.key} className="border-b align-top" data-slot-row={r.key}>
                <td className="p-2"><div className="font-semibold">{r.label}</div><div className="text-xs text-muted">{r.key}</div></td>
                <td className="max-w-xs p-2">{r.text}</td>
                <td className="p-2">{LIST_STATUS_LABEL[r.status]}{!r.confirmed && <div className="text-xs text-muted">Words not confirmed</div>}</td>
                <td className="p-2">
                  {r.liveId ? (
                    <>
                      <audio controls preload="none" src={`/api/admin/studio/recording/${r.liveId}`} className="w-44" aria-label={`Play the live recording of ${r.label}`} />
                      <Link className="block font-semibold text-navy underline" href={{ pathname: "/admin/phone/studio", query: { rec: String(r.liveId), slot: r.key } }}>Open in Studio</Link>
                    </>
                  ) : "—"}
                </td>
                <td className="p-2">
                  {r.waiting.length ? r.waiting.map((w) => (
                    <div key={w.id} className="mb-1">
                      <audio controls preload="none" src={`/api/admin/studio/recording/${w.id}`} className="w-44" aria-label={`Play the waiting upload ${w.fileName}`} />
                      <Link className="block font-semibold text-navy underline" href={{ pathname: "/admin/phone/studio", query: { rec: String(w.id), slot: r.key } }}>Open in Studio</Link>
                    </div>
                  )) : "—"}
                </td>
                <td className="p-2">{r.voice}</td>
                <td className="p-2">{r.speed != null ? `${r.speed}%` : "—"}</td>
                <td className="p-2">{r.seconds != null ? `${r.seconds} s` : "—"}</td>
                <td className="p-2">{date(r.liveDate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <nav className="mt-3 flex flex-wrap gap-2" aria-label="Pages">
          {page > 1 && <Link className="btn-ghost min-h-11" href={{ pathname: "/admin/phone/studio", query: query({ page: String(page - 1) }) }}>Previous Page</Link>}
          {page < pages && <Link className="btn-ghost min-h-11" href={{ pathname: "/admin/phone/studio", query: query({ page: String(page + 1) }) }}>Next Page</Link>}
        </nav>
      )}
    </section>
  );
}

async function FilesTab() {
  const files = await listStudioFiles();
  const loose = await filesNotInSlot();
  const row = (f: (typeof files)[number]) => ({ id: f.id, name: f.name, source: f.source, note: f.note, seconds: f.seconds, voice: f.voice, text: f.text, textStatus: f.textStatus, slots: f.slots, liveSlots: f.liveSlots, createdAt: f.createdAt.toISOString() });
  return (
    <section data-studio-files>
      <h2 className="mb-2 text-xl font-black">Not in a Slot Yet</h2>
      {loose.length ? <ul className="mb-6 grid gap-2">{loose.map((f) => <FileRow key={f.id} f={row(f)} />)}</ul> : <p className="mb-6 text-sm text-muted">Every saved file is in a slot.</p>}
      <h2 className="mb-2 text-xl font-black">All Files</h2>
      {files.length ? <ul className="grid gap-2">{files.map((f) => <FileRow key={f.id} f={row(f)} />)}</ul> : <p className="text-sm text-muted">No files saved yet.</p>}
    </section>
  );
}

async function ProjectsTab() {
  const projects = await listProjects();
  return (
    <section data-studio-projects>
      <h2 className="mb-2 text-xl font-black">Projects</h2>
      {projects.length ? (
        <ul className="grid gap-2">
          {projects.map((p) => (
            <li key={p.id} className="card flex flex-wrap items-center justify-between gap-2 p-3">
              <span className="font-semibold">{p.name}</span>
              <span className="text-sm text-muted">{p.updatedAt.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })}</span>
              <Link className="btn-ghost min-h-11" href={{ pathname: "/admin/phone/studio", query: { project: String(p.id) } }}>Open</Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No projects saved yet. In the Editor, press Save Project.</p>
      )}
    </section>
  );
}

const onOff = (v: unknown) => (v === true ? "On" : "Off");
const settingsLink = <Link className="underline" href="/admin/settings?q=Recording%20Studio">Settings</Link>;

/** Item 35: scheduled versions. Off: every line plays its Use This One recording, as now. */
async function ScheduleTab() {
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const { cleanSchedules, scheduleCalendar, RULE_LABEL } = await import("@/lib/studio/schedule");
  const { recordingsByKey } = await import("@/lib/prompt-recordings");
  const { todayISO } = await import("@/lib/dates");
  const list = cleanSchedules(st.studioSchedules);
  const byKey = await recordingsByKey();
  const rows = await fullRecordingList();
  const slots = rows.map((r) => ({ key: r.key, label: r.label, recs: (byKey.get(r.key) ?? []).filter((x) => x.complete && x.source === "upload").map((x) => ({ id: x.id, name: `Number ${x.id} ${x.fileName}` })) }));
  const cal = scheduleCalendar(list, todayISO(), 42);
  return (
    <section className="grid gap-4" data-studio-schedule>
      <h2 className="text-xl font-black">Scheduled Versions</h2>
      <p className="text-sm">Schedule switch: <strong>{onOff(st.studioScheduleOn)}</strong> (turn it on in {settingsLink}). While it is off, every line plays its Use This One recording. The Shabbos and Yom Tov rules still decide which lines play; a schedule only chooses which recording a line uses. Only a finished upload made for that line can be chosen. The first rule for a line wins.</p>
      <ScheduleEditor initial={list} slots={slots} />
      <h3 className="text-lg font-bold">The Next Six Weeks</h3>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7" data-studio-calendar>
        {cal.map((d) => (
          <div key={d.date} className={`rounded-lg border border-line p-2 text-sm ${d.plays.length ? "bg-line/30" : ""}`}>
            <div className="font-semibold">{new Date(`${d.date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).replace("Sat", "Shabbos")}</div>
            {d.plays.map((p) => <div key={p.slot}>{p.slot}: recording number {p.recordingId} ({p.rule})</div>)}
          </div>
        ))}
      </div>
      <p className="text-xs text-muted">Rule types: {Object.values(RULE_LABEL).join(", ")}.</p>
    </section>
  );
}

/** Item 37: hang-ups per recording, from the call log the phone line already keeps. */
async function HangupsTab({ sp }: { sp: SP }) {
  const { HANGUP_DAYS, hangupReport } = await import("@/lib/studio/hangups");
  const days = HANGUP_DAYS.find((d) => String(d) === sp.days) ?? 30;
  const rows = await hangupReport(days);
  return (
    <section className="grid gap-3" data-studio-hangups>
      <h2 className="text-xl font-black">Hang-Ups by Recording</h2>
      <p className="text-sm text-muted">How many callers hung up while a line was playing or waiting for a key. A call that ended after booking is not counted. The phone logs the screen, so every line on that screen shares its count.</p>
      <nav className="flex flex-wrap gap-2" aria-label="Days">
        {HANGUP_DAYS.map((d) => <Link key={d} className={`min-h-11 ${d === days ? "btn-dark" : "btn-ghost"}`} href={{ pathname: "/admin/phone/studio", query: { tab: "hangups", days: String(d) } }}>Last {d} Days</Link>)}
      </nav>
      {rows.length ? (
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr><th className="p-2 text-left">Line</th><th className="p-2 text-left">Screens</th><th className="p-2 text-right">Calls</th><th className="p-2 text-right">Hung Up</th><th className="p-2 text-right">Rate</th></tr></thead>
          <tbody>{rows.slice(0, 300).map((r) => <tr key={r.key} className="border-t border-line"><td className="p-2">{r.key}</td><td className="p-2">{r.screens.join(", ")}</td><td className="p-2 text-right">{r.reached}</td><td className="p-2 text-right">{r.hungUp}</td><td className="p-2 text-right">{r.rate}%</td></tr>)}</tbody>
        </table></div>
      ) : <p className="text-sm text-muted">No calls in these days.</p>}
    </section>
  );
}

/** Item 17: the hall list helper (stable key numbers on the phone only with hallStableKeysOn, Off). */
async function HallsTab() {
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const H = await import("@/lib/studio/hall-lists");
  const { hallEntries } = await import("@/lib/ivr/flow");
  const halls = await hallEntries(st);
  const keys = H.assignHallKeys(halls, H.cleanHallKeys(st.hallKeyNumbers));
  const stable = st.hallStableKeysOn === true;
  const lists = H.buildHallLists(halls, stable ? keys : null);
  const need = new Map(H.listsNeedingRebuild(lists, H.cleanBuilt(st.studioHallListsBuilt)).map((n) => [n.id, n.why]));
  const saved = Object.keys(H.cleanHallKeys(st.hallKeyNumbers)).length;
  return (
    <section className="grid gap-4" data-studio-halls>
      <h2 className="text-xl font-black">Hall Lists</h2>
      <p className="text-sm">Stable key numbers on the phone: <strong>{onOff(st.hallStableKeysOn)}</strong> (in {settingsLink}). Off, the phone numbers the halls by alphabetical place, as now. Before turning it on, press Save Key Numbers once so every hall keeps its number.</p>
      <p className="text-sm text-muted">{halls.length} halls; {saved} key numbers saved. The list words use the line &ldquo;For hall, press key.&rdquo;, which is still waiting for Abraham&rsquo;s OK.</p>
      <HallKeysEditor halls={halls.map((h) => ({ id: h.id, name: h.lastName, key: keys[String(h.id)] ?? 0 }))} />
      <ul className="grid gap-2">
        {lists.map((l) => (
          <li key={l.id} className="card grid gap-2 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold">{l.title}</h3>
              <span className="text-sm font-semibold">{need.get(l.id) === "new" ? "Not Recorded Yet" : need.get(l.id) === "changed" ? "Needs Recording Again" : "Up to Date"}</span>
            </div>
            <p className="text-sm">{l.text}</p>
            {need.has(l.id) && <MarkListMade id={l.id} fingerprint={l.fingerprint} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Item 36: record by phone. It costs money, so it stays Off; the price and the spoken words are listed. */
async function PhoneTab() {
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const { PHONE_RECORD_PRICE, PHONE_WORDS, MAX_SECONDS, PIN_TRIES } = await import("@/lib/studio/phone-record");
  const { config } = await import("@/lib/config");
  return (
    <section className="grid gap-3" data-studio-phone>
      <h2 className="text-xl font-black">Record by Phone</h2>
      <p className="text-sm">Switch: <strong>{onOff(st.studioPhoneRecordOn)}</strong>. PIN: <strong>{/^\d{4,8}$/.test(String(st.studioPhonePin ?? "")) ? "Set" : "Not Set"}</strong> (both in {settingsLink}; turning it on asks for the safety phrase).</p>
      <p className="text-sm">Cost: {PHONE_RECORD_PRICE} Nothing is bought or turned on here.</p>
      <p className="text-sm">How it works: point a Twilio number at {config.baseUrl()}/api/studio-phone/start, call it, enter the PIN and speak for up to {MAX_SECONDS / 60} minutes. After {PIN_TRIES} wrong PINs the call ends. The recording is saved in Files, Not in a Slot Yet.</p>
      <h3 className="font-bold">What the Owner Hears (Draft, Waiting for AbrahamWaiting for Abraham&rsquo;s OK)rsquo;s Approval)</h3>
      <ul className="list-disc pl-5 text-sm">{Object.values(PHONE_WORDS).map((w) => <li key={w}>{w}</li>)}</ul>
    </section>
  );
}
