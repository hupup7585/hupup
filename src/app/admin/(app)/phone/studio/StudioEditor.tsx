"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import * as E from "@/lib/studio/engine";
import { NOT_PUCK_WARNING, STUDIO_CHUNK_BYTES, STUDIO_MAX_BYTES, isPuck } from "@/lib/studio/store-shared";
import { getProjectAction, saveProjectAction, saveToSlotAction, startStudioFileAction, studioChunkAction, useThisOneAction } from "./actions";
import { CallFlowPlayer, CompareAB, MakeFromText, MicRecorder, MusicPanel, PronunciationTest, type MusicChoice } from "./StudioPanels";
import type { Template } from "@/lib/studio/text";
import { BatchTools, ExportImport, MultiTrack, SendForApproval, SoundTools, WordEditor } from "./StudioAdvanced";

/**
 * Recording Studio editor (Abraham, Dec 4, 2026). All editing runs here in the browser (Web Audio to open and play,
 * the shared engine to edit). The original is never changed: every save is a new file, and Save to Slot puts it on the
 * line as Uploaded, waiting for Use This One.
 */
type SlotInfo = { key: string; label: string; text: string; confirmed: boolean; liveId: number | null; waiting: number[] };
type FileInfo = { id: number; name: string; voice: string | null; text: string | null; textStatus: string | null; seconds: number | null };
type Piece = { id: number; name: string; clip: E.Clip };
export type StudioExtras = { samples: Record<string, number>; puckSpeed: number; templates: Template[]; ttsOn: boolean; music: MusicChoice[]; screens: { id: string; label: string }[]; emailApproveOn?: boolean };
type Props = { slots: SlotInfo[]; files: FileInfo[]; projects: { id: number; name: string }[]; open: { file: number | null; rec: number | null; slot: string | null; project: number | null }; extras: StudioExtras };

/** Working sample rate: clear speech, and about 200 seconds fit in the 10 MB limit. */
const RATE = 24000;
let pieceIds = 1;

async function decode(bytes: ArrayBuffer): Promise<E.Clip> {
  // a plain WAV is read by the engine (exact); anything else (MP3, M4A) by the browser
  try {
    const c = E.decodeWav(new Uint8Array(bytes));
    return c.rate === RATE ? c : E.resample(c, RATE);
  } catch {
    const Ctx = (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext) as typeof AudioContext;
    const ctx = new Ctx();
    try {
      const buf = await ctx.decodeAudioData(bytes.slice(0));
      const mono = new Float32Array(buf.length);
      for (let ch = 0; ch < buf.numberOfChannels; ch++) {
        const d = buf.getChannelData(ch);
        for (let i = 0; i < d.length; i++) mono[i] += d[i] / buf.numberOfChannels;
      }
      return E.resample(E.clip(buf.sampleRate, mono), RATE);
    } finally {
      void ctx.close();
    }
  }
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, "0")}`;

export function StudioEditor({ slots, files, projects, open, extras }: Props) {
  const router = useRouter();
  const [hist, setHist] = useState<E.History | null>(null);
  const [, force] = useState(0);
  const bump = () => force((n) => n + 1);
  const [name, setName] = useState("New Recording");
  const [meta, setMeta] = useState<{ voice: string | null; text: string | null; speed: number; parentId: number | null; slotKey: string | null; source: "upload" | "studio" | "slot" | "mic" | "tts" }>({ voice: null, text: null, speed: 100, parentId: null, slotKey: open.slot, source: "studio" });
  const [sel, setSel] = useState<E.Sel | null>(null);
  const [cursor, setCursor] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [scroll, setScroll] = useState(0);
  const [loop, setLoop] = useState(false);
  const [phone, setPhone] = useState(false);
  const [playingAt, setPlayingAt] = useState<number | null>(null);
  const [clipboard, setClipboard] = useState<E.Clip | null>(null);
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [gaps, setGaps] = useState<number[]>([]);
  const [speedPct, setSpeedPct] = useState(95);
  const [gainDb, setGainDb] = useState(3);
  const [fadeSec, setFadeSec] = useState(0.5);
  const [silenceSec, setSilenceSec] = useState(0.5);
  const [slotKey, setSlotKey] = useState(open.slot ?? "");
  const [slotFilter, setSlotFilter] = useState("");
  const [savedFile, setSavedFile] = useState<{ id: number; voice: string | null } | null>(null);
  const [waitingRec, setWaitingRec] = useState<{ slot: string; id: number } | null>(null);
  const [projectId, setProjectId] = useState<number | null>(open.project);
  const [msg, setMsg] = useState("");
  const [musicAdded, setMusicAdded] = useState<MusicChoice[]>([]);
  const [pending, start] = useTransition();
  const canvas = useRef<HTMLCanvasElement>(null);
  const audio = useRef<{ ctx: AudioContext; src: AudioBufferSourceNode; t0: number; from: number } | null>(null);
  const raf = useRef(0);
  const drag = useRef<number | null>(null);

  const c = hist?.value ?? null;
  const len = c ? E.seconds(c) : 0;
  const view = { from: scroll, to: Math.min(len, scroll + len / zoom) };

  /* ---------- open ---------- */
  const load = useCallback(async (bytes: ArrayBuffer, label: string, m: Partial<typeof meta>) => {
    try {
      const clip = await decode(bytes);
      setHist(new E.History(clip, `Opened ${label}`));
      setName(label.replace(/\.(mp3|wav|m4a)$/i, ""));
      setMeta((x) => ({ ...x, voice: null, text: null, speed: 100, parentId: null, source: "studio", ...m }));
      setSel(null); setCursor(0); setZoom(1); setScroll(0); setSavedFile(null); setWaitingRec(null);
      setMsg(`Opened ${label} (${E.seconds(clip).toFixed(2)} s).`);
    } catch {
      setMsg("That file could not be opened. Use an MP3, WAV or M4A recording.");
    }
  }, []);
  const fetchOpen = useCallback(async (url: string, label: string, m: Partial<typeof meta>) => {
    const r = await fetch(url);
    if (!r.ok) return setMsg("That recording could not be opened.");
    await load(await r.arrayBuffer(), label, m);
  }, [load]);

  useEffect(() => {
    if (open.file) {
      const f = files.find((x) => x.id === open.file);
      void fetchOpen(`/api/admin/studio/file/${open.file}`, f?.name ?? `File ${open.file}`, { parentId: open.file, voice: f?.voice ?? null, text: f?.text ?? null });
    } else if (open.rec) {
      void fetchOpen(`/api/admin/studio/recording/${open.rec}`, `${open.slot ?? "Line"} recording ${open.rec}`, { source: "slot", slotKey: open.slot });
    } else if (open.project) {
      void openProject(open.project);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- edit ---------- */
  const apply = (next: E.Clip, what: string) => {
    if (!hist) return;
    hist.do(next, what);
    setSavedFile(null);
    if (E.seconds(next) < view.from) setScroll(0);
    bump();
  };
  const need = (s = sel) => {
    if (!c) { setMsg("Open a recording first."); return null; }
    if (!s || s.to - s.from < 0.005) { setMsg("Select part of the recording first (drag across the waveform)."); return null; }
    return s;
  };
  const tools = {
    cut: () => { const s = need(); if (s && c) { setClipboard(E.copy(c, s)); apply(E.cut(c, s), `Cut ${(s.to - s.from).toFixed(2)} s`); setSel(null); setCursor(s.from); } },
    del: () => { const s = need(); if (s && c) { apply(E.cut(c, s), `Deleted ${(s.to - s.from).toFixed(2)} s`); setSel(null); setCursor(s.from); } },
    copy: () => { const s = need(); if (s && c) { setClipboard(E.copy(c, s)); setMsg(`Copied ${(s.to - s.from).toFixed(2)} s.`); } },
    paste: () => {
      if (!c || !clipboard) return setMsg("Copy something first.");
      if (sel && sel.to - sel.from > 0.005) apply(E.replace(c, sel, clipboard), `Pasted over ${(sel.to - sel.from).toFixed(2)} s`);
      else apply(E.insert(c, cursor, clipboard), `Inserted ${E.seconds(clipboard).toFixed(2)} s at ${fmt(cursor)}`);
      setSel(null);
    },
    silence: () => c && apply(E.insertSilence(c, cursor, E.cleanGap(silenceSec)), `Added ${E.cleanGap(silenceSec)} s of silence at ${fmt(cursor)}`),
    autoTrim: () => c && apply(E.trimSilence(c), "Auto-trimmed silence at the start and end"),
    trimTo: () => { const s = need(); if (s && c) { apply(E.trimTo(c, s), "Kept only the selection"); setSel(null); setCursor(0); } },
    normalize: () => c && apply(E.normalizePeak(c), "Normalized"),
    loudness: () => c && apply(E.normalizeLoudness(c), "Phone loudness"),
    louder: () => c && apply(E.gain(c, Math.abs(gainDb), sel ?? undefined), `${sel ? "Selection" : "All"} louder ${Math.abs(gainDb)} dB`),
    softer: () => c && apply(E.gain(c, -Math.abs(gainDb), sel ?? undefined), `${sel ? "Selection" : "All"} softer ${Math.abs(gainDb)} dB`),
    fadeIn: () => c && apply(E.fade(c, "in", fadeSec), `Fade in ${fadeSec} s`),
    fadeOut: () => c && apply(E.fade(c, "out", fadeSec), `Fade out ${fadeSec} s`),
    speed: () => {
      if (!c) return;
      const p = E.cleanSpeed(speedPct);
      apply(E.speed(c, p), `Speed ${p}%`);
      setMeta((m) => ({ ...m, speed: Math.round((m.speed * p) / 100) }));
    },
    split: () => {
      if (!c) return;
      const points = sel ? [sel.from, sel.to] : [cursor];
      const parts = E.split(c, points).filter((p) => p.data.length > 0);
      setPieces((ps) => [...ps, ...parts.map((p, i) => ({ id: pieceIds++, name: `${name} part ${ps.length + i + 1}`, clip: p }))]);
      setGaps((g) => [...g, ...parts.map(() => 0)]);
      setMsg(`Split into ${parts.length} clips (below). The recording here is unchanged.`);
    },
    addClip: () => { const s = sel && c ? E.copy(c, sel) : c; if (s) { setPieces((ps) => [...ps, { id: pieceIds++, name: `${name} clip ${ps.length + 1}`, clip: s }]); setGaps((g) => [...g, 0]); } },
    undo: () => { hist?.undo(); bump(); },
    redo: () => { hist?.redo(); bump(); },
  };

  /* ---------- play ---------- */
  const stop = useCallback(() => {
    cancelAnimationFrame(raf.current);
    if (audio.current) {
      try { audio.current.src.stop(); } catch { /* already stopped */ }
      void audio.current.ctx.close();
      audio.current = null;
    }
    setPlayingAt(null);
  }, []);
  const play = (from = sel?.from ?? cursor, what: E.Clip | null = c, loopSel = loop && sel ? sel : null) => {
    stop();
    if (!what) return;
    const src0 = phone ? E.phoneQuality(what) : what;
    const ctx = new AudioContext();
    const buf = ctx.createBuffer(1, src0.data.length || 1, src0.rate);
    buf.copyToChannel(new Float32Array(src0.data), 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    if (loopSel) { src.loop = true; src.loopStart = loopSel.from; src.loopEnd = loopSel.to; }
    const t0 = ctx.currentTime;
    src.start(0, Math.min(from, E.seconds(src0)));
    src.onended = () => { if (audio.current?.src === src) stop(); };
    audio.current = { ctx, src, t0, from };
    const tick = () => {
      if (!audio.current) return;
      let t = from + (audio.current.ctx.currentTime - t0);
      if (loopSel && t > loopSel.to) t = loopSel.from + ((t - loopSel.from) % (loopSel.to - loopSel.from));
      setPlayingAt(t);
      raf.current = requestAnimationFrame(tick);
    };
    tick();
  };
  useEffect(() => stop, [stop]);

  /* ---------- waveform ---------- */
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = h * dpr;
    const g = cv.getContext("2d")!;
    g.scale(dpr, dpr);
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, w, h);
    if (!c || len === 0) { g.fillStyle = "#5b6b85"; g.font = "16px sans-serif"; g.fillText("Open a recording to start.", 16, h / 2); return; }
    const x = (t: number) => ((t - view.from) / (view.to - view.from || 1)) * w;
    const top = 22;
    // ruler
    g.fillStyle = "#123d73"; g.font = "12px sans-serif";
    const span = view.to - view.from;
    const step = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60].find((s) => span / s <= 12) ?? 60;
    for (let t = Math.ceil(view.from / step) * step; t <= view.to; t += step) { g.fillRect(x(t), 0, 1, 8); g.fillText(fmt(t), x(t) + 3, 16); }
    // selection
    if (sel) { g.fillStyle = "rgba(140,203,255,0.45)"; g.fillRect(x(sel.from), top, Math.max(1, x(sel.to) - x(sel.from)), h - top); }
    // wave
    const mid = top + (h - top) / 2;
    const amp = (h - top) / 2 - 4;
    g.fillStyle = "#123d73";
    E.waveformPeaks(c, Math.floor(w), view).forEach((p, i) => g.fillRect(i, mid - p.max * amp, 1, Math.max(1, (p.max - p.min) * amp)));
    // cursor and playhead
    g.fillStyle = "#ff5a4e"; g.fillRect(x(cursor), top, 2, h - top);
    if (playingAt != null) { g.fillStyle = "#2bc48a"; g.fillRect(x(playingAt), top, 2, h - top); }
  });
  const timeAt = (clientX: number) => {
    const r = canvas.current!.getBoundingClientRect();
    return Math.max(0, Math.min(len, view.from + ((clientX - r.left) / r.width) * (view.to - view.from)));
  };
  const onDown = (e: React.PointerEvent) => { if (!c) return; (e.target as Element).setPointerCapture(e.pointerId); const t = timeAt(e.clientX); drag.current = t; setCursor(t); setSel(null); };
  const onMove = (e: React.PointerEvent) => { if (drag.current == null) return; const t = timeAt(e.clientX); const a = drag.current; if (Math.abs(t - a) > 0.005) setSel({ from: Math.min(a, t), to: Math.max(a, t) }); };
  const onUp = () => { drag.current = null; };
  const zoomBy = (f: number) => { const z = Math.min(400, Math.max(1, zoom * f)); setZoom(z); const centre = sel?.from ?? cursor; setScroll(Math.max(0, Math.min(len - len / z, centre - len / z / 2))); };
  // pinch zoom on a tablet or phone; the wheel zooms too
  const pinch = useRef<{ d: number; z: number } | null>(null);
  const onTouch = (e: React.TouchEvent) => {
    if (e.touches.length !== 2) { pinch.current = null; return; }
    const d = Math.abs(e.touches[0].clientX - e.touches[1].clientX);
    if (!pinch.current) pinch.current = { d, z: zoom };
    else zoomBy(Math.max(1, (pinch.current.z * d) / Math.max(1, pinch.current.d)) / zoom);
  };

  /* ---------- keyboard (item 31) ---------- */
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === " ") { e.preventDefault(); playingAt != null ? stop() : play(); }
      else if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? tools.redo() : tools.undo(); }
      else if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); tools.redo(); }
      else if (mod && e.key.toLowerCase() === "x") { e.preventDefault(); tools.cut(); }
      else if (mod && e.key.toLowerCase() === "c") { e.preventDefault(); tools.copy(); }
      else if (mod && e.key.toLowerCase() === "v") { e.preventDefault(); tools.paste(); }
      else if (e.key === "Delete" || e.key === "Backspace") { if (sel) { e.preventDefault(); tools.del(); } }
      else if (e.key === "+" || e.key === "=") zoomBy(2);
      else if (e.key === "-") zoomBy(0.5);
      else if (e.key.toLowerCase() === "l") setLoop((x) => !x);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  /* ---------- clips timeline ---------- */
  const dragPiece = useRef<number | null>(null);
  const movePiece = (from: number, to: number) => {
    if (to < 0 || to >= pieces.length || from === to) return;
    setPieces((ps) => { const n = [...ps]; const [p] = n.splice(from, 1); n.splice(to, 0, p); return n; });
  };
  const joinPieces = () => {
    if (!pieces.length) return;
    const joined = E.join(pieces.map((p) => p.clip), gaps.slice(0, Math.max(0, pieces.length - 1)), RATE);
    if (hist) apply(joined, `Joined ${pieces.length} clips`);
    else { setHist(new E.History(joined, `Joined ${pieces.length} clips`)); setName("Joined Recording"); }
    setSel(null); setCursor(0);
  };

  /* ---------- save ---------- */
  const wavBytes = () => (c ? E.encodeWav(c) : null);
  const upload = async (bytes: Uint8Array, extra: { name: string; note: string; source: typeof meta.source | "music"; parentId: number | null; plain?: boolean }) => {
    if (bytes.length > STUDIO_MAX_BYTES) throw new Error("This recording is over 10 MB. Cut it shorter before saving.");
    // "plain": a file of its own (music, a project clip), without this recording's voice, words and speed
    const own = extra.plain ? {} : { slotKey: meta.slotKey, seconds: len, voice: meta.voice, speedPercent: meta.speed, text: meta.text };
    const r = await startStudioFileAction({ name: extra.name, source: extra.source, sizeBytes: bytes.length, parentId: extra.parentId, ...own, note: extra.note });
    if (!r.ok) throw new Error(r.message);
    for (let i = 0, idx = 0; i < bytes.length; i += STUDIO_CHUNK_BYTES, idx++) {
      const fd = new FormData();
      fd.set("id", String(r.id)); fd.set("idx", String(idx)); fd.set("last", i + STUDIO_CHUNK_BYTES >= bytes.length ? "1" : "0");
      fd.set("data", new Blob([bytes.slice(i, i + STUDIO_CHUNK_BYTES)]));
      const p = await studioChunkAction(fd);
      if (!p.ok) throw new Error(p.message);
    }
    return r.id;
  };
  const note = () => (hist?.steps.slice(1).join(", ") || "No changes").slice(0, 1000);
  const saveNew = () => start(async () => {
    const b = wavBytes();
    if (!b) return setMsg("Open a recording first.");
    try {
      const id = await upload(b, { name, note: note(), source: meta.source === "slot" ? "studio" : meta.source, parentId: meta.parentId });
      setSavedFile({ id, voice: meta.voice });
      setMeta((m) => ({ ...m, parentId: id }));
      setMsg(`Saved as a new file (${name}). The original is unchanged.`);
      router.refresh();
    } catch (e) { setMsg((e as Error).message); }
  });
  const saveSlot = () => start(async () => {
    if (!slotKey) return setMsg("Choose the slot first.");
    const slot = slots.find((s) => s.key === slotKey);
    if (!slot) return setMsg("That slot is not on the list.");
    if (!slot.confirmed) return setMsg("Abraham has not confirmed this slot's exact text yet.");
    let notPuckOk = false;
    if (!isPuck(meta.voice)) {
      if (!window.confirm(`${NOT_PUCK_WARNING}. This clip is in another voice (${meta.voice}). Save it into ${slot.label} anyway?`)) return;
      notPuckOk = true;
    }
    if (!window.confirm(`Save into ${slot.label}? It goes in as Uploaded and waits there; callers hear it only after you press Use This One.`)) return;
    try {
      let id = savedFile?.id ?? null;
      if (!id) {
        const b = wavBytes();
        if (!b) return setMsg("Open a recording first.");
        id = await upload(b, { name, note: note(), source: meta.source === "slot" ? "studio" : meta.source, parentId: meta.parentId });
        setSavedFile({ id, voice: meta.voice });
      }
      const r = await saveToSlotAction(id, slotKey, notPuckOk);
      if (!r.ok) return setMsg(r.message);
      setWaitingRec({ slot: slotKey, id: r.recordingId });
      setMsg(r.message);
      router.refresh();
    } catch (e) { setMsg((e as Error).message); }
  });
  const useIt = () => start(async () => {
    if (!waitingRec) return;
    if (!window.confirm("Use This One: callers hear this recording from now on. Go ahead?")) return;
    const r = await useThisOneAction(waitingRec.slot, waitingRec.id);
    setMsg(r.ok ? r.message : r.message);
    if (r.ok) { setWaitingRec(null); router.refresh(); }
  });
  const download = () => {
    const b = wavBytes();
    if (!b) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([new Uint8Array(b)], { type: "audio/wav" }));
    a.download = `${name || "recording"}.wav`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  /* ---------- projects ---------- */
  const saveProject = () => start(async () => {
    // clips are saved as files first, so the project points at saved files only
    try {
      const ids: number[] = [];
      for (const p of pieces) ids.push(await upload(E.encodeWav(p.clip), { name: p.name, note: "Clip for a project", source: "studio", parentId: null, plain: true }));
      let start0 = 0;
      const clips = pieces.map((p, i) => { const r = { fileId: ids[i], start: Math.round(start0 * 1000) / 1000 }; start0 += E.seconds(p.clip) + (gaps[i] ?? 0); return r; });
      const r = await saveProjectAction(name, { tracks: [{ name: "Voice", clips }], gaps: gaps.slice(0, Math.max(0, pieces.length - 1)), speed: meta.speed }, projectId);
      if (!r.ok) return setMsg(r.message);
      setProjectId(r.id);
      setMsg("Project saved.");
    } catch (e) { setMsg((e as Error).message); }
  });
  async function openProject(id: number) {
    const r = await getProjectAction(id);
    if (!r.ok) return setMsg(r.message);
    const loaded: Piece[] = [];
    for (const cl of r.project.data.tracks[0]?.clips ?? []) {
      const res = await fetch(`/api/admin/studio/file/${cl.fileId}`);
      if (res.ok) loaded.push({ id: pieceIds++, name: files.find((f) => f.id === cl.fileId)?.name ?? `File ${cl.fileId}`, clip: await decode(await res.arrayBuffer()) });
    }
    setPieces(loaded);
    setGaps(loaded.map((_, i) => r.project.data.gaps?.[i] ?? 0));
    setName(r.project.name);
    setProjectId(r.project.id);
    setMsg(`Opened the project ${r.project.name} (${loaded.length} clips).`);
  }

  const shownSlots = slots.filter((s) => !slotFilter || `${s.key} ${s.label}`.toLowerCase().includes(slotFilter.toLowerCase())).slice(0, 200);
  const big = "min-h-12 min-w-12 text-base";
  const B = ({ on, children, title, dark }: { on: () => void; children: React.ReactNode; title?: string; dark?: boolean }) => (
    <button type="button" className={`${dark ? "btn" : "btn-ghost"} ${big}`} onClick={on} title={title} disabled={pending}>{children}</button>
  );

  return (
    <section className="grid gap-4 bg-white text-navy" data-studio-editor>
      {/* open */}
      <div className="card grid gap-3 p-4">
        <h2 className="text-xl font-black">Open a Recording</h2>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm font-semibold">New Upload (MP3, WAV or M4A)
            <input className="input min-h-12" type="file" accept=".mp3,.wav,.m4a,audio/mpeg,audio/wav,audio/mp4,audio/x-m4a" onChange={async (e) => { const f = e.target.files?.[0]; if (f) await load(await f.arrayBuffer(), f.name, { source: "upload" }); }} />
          </label>
          <label className="grid gap-1 text-sm font-semibold">Saved File
            <select className="input min-h-12" defaultValue="" onChange={(e) => { const f = files.find((x) => x.id === Number(e.target.value)); if (f) void fetchOpen(`/api/admin/studio/file/${f.id}`, f.name, { parentId: f.id, voice: f.voice, text: f.text }); }}>
              <option value="">Choose…</option>
              {files.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
          <MicRecorder onRecorded={(b, label) => void load(b, label, { source: "mic" })} />
          {projects.length > 0 && (
            <label className="grid gap-1 text-sm font-semibold">Project
              <select className="input min-h-12" defaultValue="" onChange={(e) => e.target.value && void openProject(Number(e.target.value))}>
                <option value="">Choose…</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-semibold">Find a Slot
            <input className="input min-h-12" value={slotFilter} onChange={(e) => setSlotFilter(e.target.value)} placeholder="Slot name or key" />
          </label>
          <label className="grid gap-1 text-sm font-semibold">Slot
            <select className="input min-h-12" value={slotKey} onChange={(e) => setSlotKey(e.target.value)}>
              <option value="">Choose…</option>
              {shownSlots.map((s) => <option key={s.key} value={s.key}>{s.label} ({s.key}){s.liveId ? " · Live" : ""}{s.waiting.length ? " · Waiting" : ""}</option>)}
            </select>
          </label>
        </div>
        {slotKey && (() => {
          const s = slots.find((x) => x.key === slotKey);
          if (!s) return null;
          return (
            <div className="flex flex-wrap gap-2 text-sm">
              <span className="w-full">Words: &ldquo;{s.text}&rdquo;{s.confirmed ? "" : " (not confirmed yet)"}</span>
              {s.liveId && <B on={() => void fetchOpen(`/api/admin/studio/recording/${s.liveId}`, `${s.label} live`, { source: "slot", slotKey: s.key })}>Open the Live File</B>}
              {s.waiting.map((w) => <B key={w} on={() => void fetchOpen(`/api/admin/studio/recording/${w}`, `${s.label} upload ${w}`, { source: "slot", slotKey: s.key })}>Open Waiting Upload {w}</B>)}
            </div>
          );
        })()}
      </div>

      {/* waveform */}
      <div className="card grid gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="grid flex-1 gap-1 text-sm font-semibold">Name
            <input className="input min-h-12" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="text-sm" data-studio-status>
            Length {fmt(len)} · Cursor {fmt(cursor)}{sel ? ` · Selected ${fmt(sel.from)} to ${fmt(sel.to)} (${(sel.to - sel.from).toFixed(2)} s)` : ""} · Speed {meta.speed}%{meta.voice ? ` · ${meta.voice.replace(/^Google\.en-US-Chirp3-HD-/, "")}` : ""}
          </div>
        </div>
        <canvas
          ref={canvas}
          className="h-44 w-full touch-none rounded-lg border border-line sm:h-56"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onTouchMove={onTouch}
          onTouchEnd={() => { pinch.current = null; }}
          onWheel={(e) => zoomBy(e.deltaY < 0 ? 1.25 : 0.8)}
          aria-label="Waveform: drag to select, tap to place the cursor"
          role="img"
        />
        {zoom > 1 && (
          <input type="range" aria-label="Scroll" className="h-11 w-full" min={0} max={Math.max(0, len - len / zoom)} step={0.01} value={scroll} onChange={(e) => setScroll(Number(e.target.value))} />
        )}
        <div className="flex flex-wrap gap-2">
          {playingAt == null ? <B dark on={() => play()} title="Space">Play</B> : <B dark on={stop} title="Space">Pause</B>}
          <B on={() => play(0)}>Play from Start</B>
          <B on={() => setLoop((x) => !x)} title="L">{loop ? "Loop On" : "Loop Off"}</B>
          <B on={() => setPhone((x) => !x)}>{phone ? "Caller Preview On (8 kHz)" : "Caller Preview Off"}</B>
          <B on={() => zoomBy(2)} title="+">Zoom In</B>
          <B on={() => zoomBy(0.5)} title="-">Zoom Out</B>
          <B on={() => { setSel(c ? { from: 0, to: len } : null); }}>Select All</B>
          <B on={tools.undo} title="Ctrl+Z">Undo</B>
          <B on={tools.redo} title="Ctrl+Shift+Z">Redo</B>
        </div>
      </div>

      {/* tools */}
      <div className="card grid gap-3 p-4">
        <h2 className="text-xl font-black">Edit</h2>
        <div className="flex flex-wrap gap-2">
          <B on={tools.cut} title="Ctrl+X">Cut</B>
          <B on={tools.del} title="Delete">Delete Selection</B>
          <B on={tools.copy} title="Ctrl+C">Copy</B>
          <B on={tools.paste} title="Ctrl+V">Paste</B>
          <B on={tools.trimTo}>Trim to Selection</B>
          <B on={tools.autoTrim}>Auto-Trim Silence</B>
          <B on={tools.split}>Split into Clips</B>
          <B on={tools.addClip}>Add to Clips</B>
          <B on={tools.normalize}>Normalize</B>
          <B on={tools.loudness}>Phone Loudness</B>
        </div>
        {c && (() => { const off = E.loudnessOff(c); return <p className="text-sm" data-loudness-check>Loudness check: {off == null ? "silent" : Math.abs(off) <= 2 ? "right for the phone" : off > 0 ? `too loud by ${off} dB` : `too soft by ${-off} dB`}.</p>; })()}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="grid gap-1">
            <label className="text-sm font-semibold" htmlFor="st-gain">Louder or Softer (Decibels)</label>
            <input id="st-gain" className="input min-h-12" type="number" min={0.5} max={24} step={0.5} value={gainDb} onChange={(e) => setGainDb(Number(e.target.value))} />
            <div className="flex gap-2"><B on={tools.louder}>Louder</B><B on={tools.softer}>Softer</B></div>
          </div>
          <div className="grid gap-1">
            <label className="text-sm font-semibold" htmlFor="st-fade">Fade (Seconds)</label>
            <input id="st-fade" className="input min-h-12" type="number" min={0.1} max={5} step={0.1} value={fadeSec} onChange={(e) => setFadeSec(Number(e.target.value))} />
            <div className="flex gap-2"><B on={tools.fadeIn}>Fade In</B><B on={tools.fadeOut}>Fade Out</B></div>
          </div>
          <div className="grid gap-1">
            <label className="text-sm font-semibold" htmlFor="st-speed">Speed (Percent, Same Pitch)</label>
            <input id="st-speed" className="input min-h-12" type="number" min={50} max={200} step={1} value={speedPct} onChange={(e) => setSpeedPct(Number(e.target.value))} />
            <B on={tools.speed}>Change Speed</B>
          </div>
          <div className="grid gap-1">
            <label className="text-sm font-semibold" htmlFor="st-sil">Silence at the Cursor (Seconds)</label>
            <input id="st-sil" className="input min-h-12" type="number" min={0.1} max={3} step={0.1} value={silenceSec} onChange={(e) => setSilenceSec(Number(e.target.value))} />
            <B on={tools.silence}>Add Silence</B>
          </div>
        </div>
        {hist && (
          <details>
            <summary className="cursor-pointer font-semibold">History ({hist.steps.length - 1} Changes)</summary>
            <ol className="mt-2 grid gap-1 text-sm">
              {hist.steps.map((s, i) => (
                <li key={i} className="flex items-center gap-2">
                  <span>{i}. {s}</span>
                  {i < hist.steps.length - 1 && <button type="button" className="btn-ghost min-h-11" onClick={() => { hist.goTo(i); bump(); }}>Go Back Here</button>}
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>

      {/* clips and timeline */}
      <div className="card grid gap-3 p-4" data-studio-clips>
        <h2 className="text-xl font-black">Clips</h2>
        {pieces.length === 0 ? (
          <p className="text-sm text-muted">Split a recording or press Add to Clips. Then drag the clips into order, set the gap after each one, and press Join.</p>
        ) : (
          <ol className="grid gap-2">
            {pieces.map((p, i) => (
              <li key={p.id} draggable onDragStart={() => { dragPiece.current = i; }} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (dragPiece.current != null) movePiece(dragPiece.current, i); dragPiece.current = null; }} className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-2">
                <span className="cursor-grab select-none font-bold" aria-hidden>⠿</span>
                <input className="input min-h-12 flex-1" aria-label={`Clip ${i + 1} name`} value={p.name} onChange={(e) => setPieces((ps) => ps.map((x) => (x.id === p.id ? { ...x, name: e.target.value } : x)))} />
                <span className="text-sm">{E.seconds(p.clip).toFixed(2)} s</span>
                <B on={() => play(0, p.clip, null)}>Play</B>
                <B on={() => movePiece(i, i - 1)}>Up</B>
                <B on={() => movePiece(i, i + 1)}>Down</B>
                <B on={() => { setHist(new E.History(p.clip, `Opened clip ${p.name}`)); setName(p.name); setSel(null); setCursor(0); }}>Edit</B>
                <B on={() => { const id = p.id; setPieces((ps) => ps.filter((x) => x.id !== id)); setGaps((g) => g.filter((_, j) => j !== i)); }}>Remove</B>
                {i < pieces.length - 1 && (
                  <label className="flex items-center gap-2 text-sm font-semibold">Gap After
                    <select className="input min-h-12 w-24" value={gaps[i] ?? 0} onChange={(e) => setGaps((g) => { const n = [...g]; n[i] = E.cleanGap(e.target.value); return n; })}>
                      {Array.from({ length: 31 }, (_, k) => k / 10).map((v) => <option key={v} value={v}>{v.toFixed(1)} s</option>)}
                    </select>
                  </label>
                )}
              </li>
            ))}
          </ol>
        )}
        {pieces.length > 0 && <div className="flex flex-wrap gap-2"><B dark on={joinPieces}>Join Clips</B><B on={saveProject}>Save Project</B></div>}
      </div>

      <MakeFromText
        samples={extras.samples}
        puckSpeed={extras.puckSpeed}
        templates={extras.templates}
        ttsOn={extras.ttsOn}
        onMade={(id, voice, text, speed) => void fetchOpen(`/api/admin/studio/file/${id}`, "Made from text", { parentId: id, voice, text, speed, source: "tts" })}
      />
      <div className="card p-4"><PronunciationTest ttsOn={extras.ttsOn} onPlay={(x) => play(0, x, null)} /></div>
      <MusicPanel
        music={[...extras.music, ...musicAdded]}
        current={c}
        apply={apply}
        play={(x) => play(0, x, null)}
        decode={decode}
        onUpload={async (bytes, n) => {
          try {
            const id = await upload(new Uint8Array(bytes), { name: n, note: "Music added to the library", source: "music", parentId: null, plain: true });
            setMusicAdded((m) => [...m, { key: `f${id}`, name: n, url: `/api/admin/studio/file/${id}` }]);
            setMsg(`Added ${n} to the music library.`);
          } catch (e) { setMsg((e as Error).message); }
        }}
      />
      <SoundTools current={c} sel={sel} apply={apply} />
      <WordEditor key={hist ? hist.steps[0] : "none"} current={c} text={meta.text} onSelect={(x) => setSel(x)} apply={apply} />
      <MultiTrack pieces={pieces} rate={RATE} play={(x) => play(0, x, null)} onRender={(x) => { if (hist) apply(x, "Used the track mix"); else { setHist(new E.History(x, "Track mix")); bump(); } }} />
      <BatchTools files={files} decode={decode} upload={upload} />
      <ExportImport upload={upload} />
      <CompareAB liveUrl={(() => { const s = slots.find((x) => x.key === (meta.slotKey ?? slotKey)); return s?.liveId ? `/api/admin/studio/recording/${s.liveId}` : null; })()} current={c} play={(x) => play(0, x, null)} decode={decode} />

      {/* save */}
      <div className="card grid gap-3 p-4" data-studio-save>
        <h2 className="text-xl font-black">Save</h2>
        <p className="text-sm text-muted">Saving never changes the original. Save to Slot puts the file on the line as Uploaded; callers hear it only after Use This One.</p>
        {meta.text && <p className="text-sm">Words kept with this clip (draft until Abraham confirms): &ldquo;{meta.text}&rdquo;</p>}
        {!isPuck(meta.voice) && <p className="text-sm font-semibold" role="alert">{NOT_PUCK_WARNING}.</p>}
        <div className="flex flex-wrap gap-2">
          <B dark on={saveNew}>Save as New File</B>
          <B on={saveSlot}>Save to Slot{slotKey ? ` (${slotKey})` : ""}</B>
          <B on={download}>Download</B>
          {waitingRec && <B dark on={useIt}>Use This One</B>}
        </div>
        <SendForApproval fileId={savedFile?.id ?? meta.parentId ?? null} on={Boolean(extras.emailApproveOn)} />
      </div>
      <CallFlowPlayer screens={extras.screens} />
      {msg && <p className="font-semibold" role="status" data-studio-msg>{msg}</p>}
    </section>
  );
}
