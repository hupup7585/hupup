import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { STUDIO_OFF, filesNotInSlot, listProjects, listStudioFiles, studioOn } from "@/lib/studio/store";
import { LIST_STATUS_LABEL, filterList, fullRecordingList, type ListStatus } from "@/lib/studio/full-list";
import { StudioEditor, type StudioExtras } from "./StudioEditor";
import { FileRow } from "./FileRow";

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
] as const;
type Tab = (typeof TABS)[number][0];
const PER_PAGE = 100;

type SP = { tab?: string; q?: string; status?: string; kind?: string; group?: string; page?: string; file?: string; rec?: string; slot?: string; project?: string };

export default async function StudioPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireOwner("/admin/phone/studio");
  const sp = await searchParams;
  const on = studioOn((await getSettings()) as unknown as Record<string, unknown>);
  const tab: Tab = TABS.find(([k]) => k === sp.tab)?.[0] ?? "editor";
  return (
    <div className="w-full bg-white text-navy" data-recording-studio>
      <h1 className="text-2xl font-black sm:text-3xl">Recording Studio</h1>
      <p className="mb-4 mt-1 text-muted">
        Edit phone recordings: open a line&rsquo;s recording, a waiting upload or a new file, edit it, hear it as a caller hears it, and save it as a new file or into a slot. The original is never
        changed. A file saved into a slot waits there as Uploaded: callers hear it only after you press Use This One.
      </p>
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
