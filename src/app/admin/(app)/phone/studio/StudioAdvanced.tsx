"use client";

import { useState, useTransition } from "react";
import * as E from "@/lib/studio/engine";
import * as F from "@/lib/studio/effects";
import { wordTimes } from "@/lib/studio/word-times";
import { makeStoredZip, readStoredZip, type LibraryManifest } from "@/lib/studio/zip-browser";
import { exportListAction, saveProjectAction, sendApprovalAction } from "./actions";

/** Recording Studio stage 5 panels: sound tools, phone loudness, word editing, tracks, batch, export and import, approval. */
type Apply = (c: E.Clip, what: string) => void;
type Upload = (bytes: Uint8Array, extra: { name: string; note: string; source: "studio" | "music"; parentId: number | null; plain?: boolean }) => Promise<number>;
const B = ({ on, children, dark }: { on: () => void; children: React.ReactNode; dark?: boolean }) => (
  <button type="button" className={`${dark ? "btn-dark" : "btn-ghost"} min-h-12 min-w-12`} onClick={on}>{children}</button>
);
const db1 = (v: number) => (Number.isFinite(v) ? `${v.toFixed(1)} dB` : "silent");

/* ---------- items 21, 22, 25: sound tools and the phone loudness check ---------- */
export function SoundTools({ current, sel, apply }: { current: E.Clip | null; sel: E.Sel | null; apply: Apply }) {
  const [semi, setSemi] = useState(0);
  const [msg, setMsg] = useState("");
  const run = (f: (c: E.Clip) => E.Clip, what: string) => {
    if (!current) return setMsg("Open a recording first.");
    // with a selection, only that part changes
    if (sel && sel.to - sel.from > 0.005) apply(E.replace(current, sel, f(E.copy(current, sel))), `${what} (selection)`);
    else apply(f(current), what);
    setMsg("");
  };
  const off = current ? E.loudnessOff(current) : null;
  return (
    <div className="card grid gap-3 p-4" data-studio-sound-tools>
      <h2 className="text-xl font-black">Sound Tools</h2>
      <p className="text-sm text-muted">Each tool works on the selection, or on the whole recording when nothing is selected. Undo takes it back.</p>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(F.EQ_PRESETS) as (keyof typeof F.EQ_PRESETS)[]).map((k) => <B key={k} on={() => run((c) => F.eq(c, k), `EQ ${F.EQ_LABELS[k]}`)}>EQ {F.EQ_LABELS[k]}</B>)}
        <B on={() => run((c) => F.compress(c), "Compressor")}>Compressor</B>
        <B on={() => run((c) => F.limit(c, -1), "Limiter at -1 dB")}>Limiter</B>
        <B on={() => run((c) => F.reduceNoise(c), "Noise reduction")}>Reduce Noise</B>
        <B on={() => run((c) => F.deEss(c), "De-ess")}>Soften S Sounds</B>
        <B on={() => run((c) => F.removeClicks(c), "Clicks removed")}>Remove Clicks</B>
        <B on={() => run((c) => F.reverb(c), "Room sound")}>Add Room Sound</B>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm font-semibold" htmlFor="st-pitch">Pitch (Half Steps)
          <input id="st-pitch" className="input min-h-12 w-28" type="number" min={-6} max={6} step={0.5} value={semi} onChange={(e) => setSemi(Math.max(-6, Math.min(6, Number(e.target.value) || 0)))} />
        </label>
        <B on={() => semi && run((c) => F.pitch(c, semi), `Pitch ${semi > 0 ? "+" : ""}${semi}`)}>Change Pitch</B>
      </div>
      <div className="rounded-lg border border-line p-3" data-studio-loudness>
        <h3 className="font-bold">Phone Loudness Check</h3>
        {current ? (
          <p className="text-sm">
            Loudness {db1(E.toDb(E.rms(current)))}, peak {db1(E.toDb(E.peak(current)))}. Phone level is {E.PHONE_LOUDNESS_DB} dB:{" "}
            {off == null ? "no sound found." : Math.abs(off) < 1 ? "this is right for the phone." : off > 0 ? `${off.toFixed(1)} dB too quiet.` : `${(-off).toFixed(1)} dB too loud.`}
          </p>
        ) : <p className="text-sm text-muted">Open a recording to check it.</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          <B on={() => run((c) => E.normalizeLoudness(c), "Set to phone loudness")}>Set to Phone Loudness</B>
        </div>
      </div>
      {msg && <p className="text-sm font-semibold" role="status">{msg}</p>}
    </div>
  );
}

/* ---------- item 26: word editing (times are estimated from the pauses) ---------- */
export function WordEditor({ current, text, onSelect, apply }: { current: E.Clip | null; text: string | null; onSelect: (s: E.Sel) => void; apply: Apply }) {
  const [words, setWords] = useState(text ?? "");
  const list = current && words.trim() ? wordTimes(current, words.trim().split(/\s+/)) : [];
  return (
    <div className="card grid gap-3 p-4" data-studio-words>
      <h2 className="text-xl font-black">Edit by Words</h2>
      <p className="text-sm text-muted">Type or check the words the recording says. Press a word to select it on the waveform, or take it out. The times are estimated from the pauses, so listen before saving.</p>
      <label className="grid gap-1 text-sm font-semibold" htmlFor="st-words">Words in This Recording
        <textarea id="st-words" className="input min-h-20" value={words} onChange={(e) => setWords(e.target.value)} />
      </label>
      {list.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {list.map((w, i) => (
            <li key={i} className="flex items-center gap-1 rounded-lg border border-line p-1">
              <button type="button" className="btn-ghost min-h-11" onClick={() => onSelect({ from: w.from, to: w.to })}>{w.word}</button>
              <button type="button" className="btn-ghost min-h-11" aria-label={`Take out ${w.word}`} onClick={() => current && apply(E.cut(current, { from: w.from, to: w.to }), `Took out "${w.word}"`)}>✕</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------- items 27, 28: tracks, markers, ripple delete, snap ---------- */
type TItem = { id: string; name: string; clip: E.Clip; start: number };
export function MultiTrack({ pieces, rate, play, onRender }: { pieces: { id: number; name: string; clip: E.Clip }[]; rate: number; play: (c: E.Clip) => void; onRender: (c: E.Clip) => void }) {
  const [tracks, setTracks] = useState<F.Track[]>([{ name: "Voice", kind: "voice", clips: [] }, { name: "Music", kind: "music", clips: [] }, { name: "Sound Effects", kind: "effects", clips: [] }]);
  const [markers, setMarkers] = useState<F.Marker[]>([]);
  const [snapOn, setSnapOn] = useState(true);
  const [mk, setMk] = useState({ at: 0, name: "" });
  const end = (t: F.Track) => t.clips.reduce((m, c) => Math.max(m, c.start + E.seconds(c.clip)), 0);
  const add = (ti: number, p: { id: number; name: string; clip: E.Clip }) => setTracks((ts) => ts.map((t, i) => (i === ti ? { ...t, clips: [...t.clips, { id: `${p.id}-${Date.now()}`, name: p.name, clip: p.clip, start: F.snap(end(t), snapOn) } as TItem] } : t)));
  const upd = (ti: number, f: (t: F.Track) => F.Track) => setTracks((ts) => ts.map((t, i) => (i === ti ? f(t) : t)));
  const mix = () => F.renderTracks(tracks, rate);
  return (
    <div className="card grid gap-3 p-4" data-studio-tracks>
      <h2 className="text-xl font-black">Tracks</h2>
      <p className="text-sm text-muted">Put clips on the voice, music and sound effect tracks, set where each starts, then play or use the mix. Ripple Delete closes the gap after a clip.</p>
      <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-6 w-6" checked={snapOn} onChange={(e) => setSnapOn(e.target.checked)} /> Snap to 0.1 s</label>
      {tracks.map((t, ti) => (
        <div key={t.name} className="rounded-lg border border-line p-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-bold">{t.name}</h3>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-6 w-6" checked={Boolean(t.mute)} onChange={(e) => upd(ti, (x) => ({ ...x, mute: e.target.checked }))} /> Mute</label>
            <label className="flex items-center gap-2 text-sm">Volume (dB)
              <input className="input min-h-12 w-24" type="number" min={-30} max={12} step={1} value={t.gainDb ?? 0} onChange={(e) => upd(ti, (x) => ({ ...x, gainDb: Number(e.target.value) || 0 }))} />
            </label>
            {pieces.length > 0 && (
              <select className="input min-h-12" aria-label={`Add a clip to ${t.name}`} value="" onChange={(e) => { const p = pieces.find((x) => String(x.id) === e.target.value); if (p) add(ti, p); }}>
                <option value="">Add a Clip…</option>
                {pieces.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            )}
          </div>
          <ul className="mt-2 grid gap-1">
            {t.clips.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold">{c.name}</span>
                <label className="flex items-center gap-1">Starts At (s)
                  <input className="input min-h-12 w-24" type="number" min={0} step={0.1} value={c.start} onChange={(e) => upd(ti, (x) => F.moveClip(x, c.id, Number(e.target.value) || 0, snapOn))} />
                </label>
                <span>{E.seconds(c.clip).toFixed(2)} s</span>
                <B on={() => upd(ti, (x) => ({ ...x, clips: x.clips.filter((y) => y.id !== c.id) }))}>Remove</B>
                <B on={() => upd(ti, (x) => F.rippleDelete(x, c.id))}>Ripple Delete</B>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm font-semibold">Marker At (s)<input className="input min-h-12 w-24" type="number" min={0} step={0.1} value={mk.at} onChange={(e) => setMk({ ...mk, at: Number(e.target.value) || 0 })} /></label>
        <label className="grid gap-1 text-sm font-semibold">Marker Name<input className="input min-h-12" value={mk.name} onChange={(e) => setMk({ ...mk, name: e.target.value })} /></label>
        <B on={() => setMarkers((m) => F.cleanMarkers([...m, mk]))}>Add Marker</B>
      </div>
      {markers.length > 0 && <ul className="text-sm">{markers.map((m, i) => <li key={i}>{m.at.toFixed(1)} s: {m.name} <button type="button" className="btn-ghost min-h-11" onClick={() => setMarkers((x) => x.filter((_, j) => j !== i))}>Remove</button></li>)}</ul>}
      <div className="flex flex-wrap gap-2">
        <B on={() => play(mix())}>Play the Mix</B>
        <B dark on={() => onRender(mix())}>Use the Mix in the Editor</B>
      </div>
    </div>
  );
}

/* ---------- item 31: batch tools with a preview list ---------- */
type BatchFile = { id: number; name: string };
const BATCH = { loud: "Set to Phone Loudness", trim: "Trim Silence at the Ends", fade: "Fade In and Out (0.05 s)" } as const;
export function BatchTools({ files, decode, upload }: { files: BatchFile[]; decode: (b: ArrayBuffer) => Promise<E.Clip>; upload: Upload }) {
  const [pick, setPick] = useState<number[]>([]);
  const [steps, setSteps] = useState<(keyof typeof BATCH)[]>(["loud"]);
  const [preview, setPreview] = useState<{ id: number; name: string; before: string; after: string; clip: E.Clip }[]>([]);
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const doOne = (c: E.Clip) => steps.reduce((x, s) => (s === "loud" ? E.normalizeLoudness(x) : s === "trim" ? E.trimSilence(x) : E.fade(E.fade(x, "in", 0.05), "out", 0.05)), c);
  const make = () => start(async () => {
    setMsg("");
    const out: typeof preview = [];
    for (const id of pick) {
      const r = await fetch(`/api/admin/studio/file/${id}`);
      if (!r.ok) { setMsg(`File ${id} could not be opened.`); continue; }
      const c = await decode(await r.arrayBuffer());
      const d = doOne(c);
      out.push({ id, name: files.find((f) => f.id === id)?.name ?? `File ${id}`, before: `${E.seconds(c).toFixed(2)} s, ${db1(E.toDb(E.rms(c)))}`, after: `${E.seconds(d).toFixed(2)} s, ${db1(E.toDb(E.rms(d)))}`, clip: d });
    }
    setPreview(out);
  });
  const saveAll = () => start(async () => {
    let n = 0;
    for (const p of preview) {
      try { await upload(E.encodeWav(p.clip), { name: `${p.name} (batch)`, note: steps.map((s) => BATCH[s]).join(", "), source: "studio", parentId: p.id }); n++; } catch (e) { setMsg((e as Error).message); }
    }
    setMsg(`Saved ${n} new files. The originals are not changed.`);
    setPreview([]);
  });
  return (
    <div className="card grid gap-3 p-4" data-studio-batch>
      <h2 className="text-xl font-black">Batch Tools</h2>
      <p className="text-sm text-muted">Choose files and steps, press Preview to see each result, then save them all as new files. Nothing goes on the phone line.</p>
      <fieldset className="flex flex-wrap gap-3"><legend className="text-sm font-semibold">Steps</legend>
        {(Object.keys(BATCH) as (keyof typeof BATCH)[]).map((k) => (
          <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-6 w-6" checked={steps.includes(k)} onChange={(e) => setSteps((s) => (e.target.checked ? [...s, k] : s.filter((x) => x !== k)))} /> {BATCH[k]}</label>
        ))}
      </fieldset>
      <fieldset className="grid max-h-60 gap-1 overflow-auto"><legend className="text-sm font-semibold">Files</legend>
        {files.map((f) => (
          <label key={f.id} className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-6 w-6" checked={pick.includes(f.id)} onChange={(e) => setPick((p) => (e.target.checked ? [...p, f.id] : p.filter((x) => x !== f.id)))} /> {f.name}</label>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <B on={make}>{pending ? "Working…" : "Preview"}</B>
        {preview.length > 0 && <B dark on={saveAll}>Save All as New Files</B>}
      </div>
      {preview.length > 0 && (
        <table className="w-full text-sm"><thead><tr><th className="p-1 text-left">File</th><th className="p-1 text-left">Before</th><th className="p-1 text-left">After</th></tr></thead>
          <tbody>{preview.map((p) => <tr key={p.id}><td className="p-1">{p.name}</td><td className="p-1">{p.before}</td><td className="p-1">{p.after}</td></tr>)}</tbody></table>
      )}
      {msg && <p className="text-sm font-semibold" role="status">{msg}</p>}
    </div>
  );
}

/* ---------- item 33: export and import the library (the zip is made in the browser) ---------- */
export function ExportImport({ upload }: { upload: Upload }) {
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const exportAll = () => start(async () => {
    setMsg("");
    const r = await exportListAction(null);
    if (!r.ok) return setMsg(r.message);
    const files: { name: string; data: Uint8Array }[] = [];
    const manifest: LibraryManifest = { kind: "hupup-recording-studio", version: 1, files: [], projects: r.projects };
    for (const f of r.files) {
      const res = await fetch(`/api/admin/studio/file/${f.id}`);
      if (!res.ok) continue;
      const ext = f.contentType === "audio/mpeg" ? "mp3" : f.contentType === "audio/mp4" ? "m4a" : "wav";
      const zipName = `files/${f.id} ${f.name.replace(/[^\w .-]/g, "")}.${ext}`;
      files.push({ name: zipName, data: new Uint8Array(await res.arrayBuffer()) });
      manifest.files.push({ zipName, id: f.id, name: f.name, source: f.source, voice: f.voice, speedPercent: f.speedPercent, text: f.text, note: f.note, seconds: f.seconds });
    }
    files.unshift({ name: "manifest.json", data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)) });
    const zip = makeStoredZip(files);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([new Uint8Array(zip)], { type: "application/zip" }));
    a.download = `recording-studio-${new Date().toISOString().slice(0, 10)}.zip`;
    a.click();
    setMsg(`Exported ${manifest.files.length} files and ${manifest.projects.length} projects.`);
  });
  const importZip = (file: File) => start(async () => {
    setMsg("");
    try {
      const all = readStoredZip(new Uint8Array(await file.arrayBuffer()));
      const man = all.find((f) => f.name === "manifest.json");
      if (!man) throw new Error("This zip was not exported from the Recording Studio.");
      const m = JSON.parse(new TextDecoder().decode(man.data)) as LibraryManifest;
      if (m.kind !== "hupup-recording-studio") throw new Error("This zip was not exported from the Recording Studio.");
      const idMap = new Map<number, number>();
      for (const f of m.files) {
        const data = all.find((x) => x.name === f.zipName)?.data;
        if (!data) continue;
        idMap.set(f.id, await upload(data, { name: f.name, note: `Imported${f.note ? `: ${f.note}` : ""}`, source: f.source === "music" ? "music" : "studio", parentId: null, plain: true }));
      }
      for (const p of m.projects) {
        const d = JSON.parse(JSON.stringify(p.data ?? {})) as { tracks?: { clips: { fileId: number }[] }[] };
        for (const t of d.tracks ?? []) for (const c of t.clips) c.fileId = idMap.get(c.fileId) ?? c.fileId;
        await saveProjectAction(`${p.name} (imported)`, d, null);
      }
      setMsg(`Imported ${idMap.size} files and ${m.projects.length} projects as new files. Nothing is on the phone line.`);
    } catch (e) { setMsg((e as Error).message); }
  });
  return (
    <div className="card grid gap-3 p-4" data-studio-export>
      <h2 className="text-xl font-black">Export and Import</h2>
      <p className="text-sm text-muted">Export saves every studio file and project in one zip on this device. Import adds a zip&rsquo;s files and projects as new files; nothing is replaced.</p>
      <div className="flex flex-wrap items-center gap-2">
        <B on={exportAll}>{pending ? "Working…" : "Export Library"}</B>
        <label className="btn-ghost min-h-12 cursor-pointer">Import a Zip<input type="file" accept=".zip,application/zip" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) importZip(f); e.target.value = ""; }} /></label>
      </div>
      {msg && <p className="text-sm font-semibold" role="status">{msg}</p>}
    </div>
  );
}

/* ---------- item 38: Send for Approval (switch studioEmailApproveOn, Off) ---------- */
export function SendForApproval({ fileId, on }: { fileId: number | null; on: boolean }) {
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  if (!on) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" data-studio-approve-email>
      <B on={() => start(async () => {
        if (!fileId) return setMsg("Save the clip first, then send it for approval.");
        const r = await sendApprovalAction(fileId);
        setMsg(r.ok ? r.message : r.message);
      })}>{pending ? "Sending…" : "Send for Approval"}</B>
      {msg && <span className="text-sm font-semibold" role="status">{msg}</span>}
    </div>
  );
}
