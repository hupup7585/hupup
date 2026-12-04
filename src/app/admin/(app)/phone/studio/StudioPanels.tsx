"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import * as E from "@/lib/studio/engine";
import { STUDIO_VOICES, checkText, fillTemplate, plainWords, templateParts, textBlocked, voiceLabel, type Template } from "@/lib/studio/text";
import { callFlowAction, makeFromTextAction, makeWordAction } from "./actions";

/** Recording Studio panels (stage 4): Make from Text, microphone, background music, A/B compare, call flow player. */
const big = "min-h-12 min-w-12 text-base";

/* ---------- Make from Text (items 11, 23, 24, 29, 30) ---------- */
export function MakeFromText({ samples, puckSpeed, templates, ttsOn, onMade }: { samples: Record<string, number>; puckSpeed: number; templates: Template[]; ttsOn: boolean; onMade: (fileId: number, voice: string, text: string, speed: number) => void }) {
  const [text, setText] = useState("");
  const [voice, setVoice] = useState(STUDIO_VOICES[0]);
  const [speed, setSpeed] = useState(puckSpeed);
  const [name, setName] = useState("");
  const [tpl, setTpl] = useState<Template | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const checks = text.trim() ? checkText(plainWords(text)) : [];
  const make = (override: boolean) => start(async () => {
    setMsg("");
    const r = await makeFromTextAction({ text, voice, speed, name, overrideWarnings: override });
    if (!r.ok) return setMsg(r.message);
    onMade(r.id, voice, text, speed);
    setMsg("Made. It is a draft: the words and the clip wait for Abraham's OK.");
  });
  const useTemplate = (t: Template | null) => { setTpl(t); setValues(t ? { ...t.samples } : {}); if (t) setText(fillTemplate(t.text, t.samples).text); };
  return (
    <div className="card grid gap-3 p-4" data-make-from-text>
      <h2 className="text-xl font-black">Make From Text</h2>
      {!ttsOn && <p className="text-sm font-semibold">Off: making a clip uses the paid Google voice (Make Recording switch). The checks below still work.</p>}
      {templates.length > 0 && (
        <label className="grid gap-1 text-sm font-semibold">Template
          <select className="input min-h-12" value={tpl?.name ?? ""} onChange={(e) => useTemplate(templates.find((t) => t.name === e.target.value) ?? null)}>
            <option value="">None</option>
            {templates.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
          </select>
        </label>
      )}
      {tpl && templateParts(tpl.text).map((k) => (
        <label key={k} className="grid gap-1 text-sm font-semibold">{k}
          <input className="input min-h-12" value={values[k] ?? ""} onChange={(e) => { const v = { ...values, [k]: e.target.value }; setValues(v); setText(fillTemplate(tpl.text, v).text); }} />
        </label>
      ))}
      <label className="grid gap-1 text-sm font-semibold">Words
        <textarea className="input min-h-28" value={text} onChange={(e) => setText(e.target.value)} placeholder="Type the exact words. Marks: [pause 0.5] for a pause, *word* to stress a word, {slow: words} or {90%: words} for the speed of one part." />
      </label>
      {checks.length > 0 && (
        <ul className="grid gap-1 text-sm" data-text-checks>
          {checks.map((c, i) => <li key={i} className={c.level === "stop" ? "font-semibold" : ""}>{c.level === "stop" ? "Fix: " : "Check: "}{c.message}</li>)}
        </ul>
      )}
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="grid gap-1 text-sm font-semibold">Voice
          <select className="input min-h-12" value={voice} onChange={(e) => setVoice(e.target.value)}>
            {STUDIO_VOICES.map((v) => <option key={v} value={v}>{voiceLabel(v)}{v === STUDIO_VOICES[0] ? " (Hotline Voice)" : ""}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-semibold">Speed (Percent)
          <input className="input min-h-12" type="number" min={50} max={200} step={1} value={speed} onChange={(e) => setSpeed(E.cleanSpeed(e.target.value))} />
        </label>
        <label className="grid gap-1 text-sm font-semibold">Name
          <input className="input min-h-12" value={name} onChange={(e) => setName(e.target.value)} placeholder="Optional" />
        </label>
      </div>
      <p className="text-sm text-muted">Current speed: {speed}%{/Puck/.test(voice) ? ` (Puck clips are made at ${puckSpeed}%)` : ""}. The pronunciation list (Phone, Pronunciation) is used for every clip made.</p>
      <div className="flex flex-wrap items-center gap-2">
        {samples[voice] ? <audio controls preload="none" src={`/api/admin/studio/recording/${samples[voice]}`} aria-label={`Play a sample of ${voiceLabel(voice)}`} /> : <span className="text-sm text-muted">No saved sample for this voice yet.</span>}
        <button type="button" className={`btn ${big}`} disabled={pending || !ttsOn || textBlocked(checks)} onClick={() => make(false)}>Make Clip</button>
        {checks.length > 0 && !textBlocked(checks) && <button type="button" className={`btn-ghost ${big}`} disabled={pending || !ttsOn} onClick={() => make(true)}>Make Anyway</button>}
      </div>
      {msg && <p className="text-sm font-semibold" role="status">{msg}</p>}
    </div>
  );
}

/** Item 23: hear how the voice says a word with the pronunciation list (uses the paid Google voice). */
export function PronunciationTest({ ttsOn, onPlay }: { ttsOn: boolean; onPlay: (c: E.Clip) => void }) {
  const [word, setWord] = useState("");
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-end gap-2" data-pronunciation-test>
      <label className="grid gap-1 text-sm font-semibold">Test a Word
        <input className="input min-h-12" value={word} onChange={(e) => setWord(e.target.value)} placeholder="Kiryas Joel" />
      </label>
      <button type="button" className={`btn-ghost ${big}`} disabled={pending || !ttsOn || !word.trim()} onClick={() => start(async () => {
        const r = await makeWordAction(word, STUDIO_VOICES[0], 100);
        if (!r.ok) return setMsg(r.message);
        setMsg("");
        onPlay(E.decodeWav(Uint8Array.from(r.wav)));
      })}>Play Test</button>
      <a className={`btn-ghost ${big}`} href="/admin/phone/pronunciation">Pronunciation List</a>
      {msg && <span className="text-sm font-semibold">{msg}</span>}
    </div>
  );
}

/* ---------- Microphone (item 12) ---------- */
export function MicRecorder({ onRecorded }: { onRecorded: (bytes: ArrayBuffer, label: string) => void }) {
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [secs, setSecs] = useState(0);
  const [msg, setMsg] = useState("");
  const chunks = useRef<Blob[]>([]);
  useEffect(() => {
    if (!rec) return;
    // the seconds shown while recording, one step a second (a local clock: nothing is asked of the server)
    const t = setTimeout(() => setSecs((s) => s + 1), 1000);
    return () => clearTimeout(t);
  }, [rec, secs]);
  const startRec = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const r = new MediaRecorder(stream);
      chunks.current = [];
      r.ondataavailable = (e) => chunks.current.push(e.data);
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        onRecorded(await new Blob(chunks.current, { type: r.mimeType }).arrayBuffer(), `Microphone ${new Date().toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })}`);
      };
      r.start();
      setSecs(0);
      setRec(r);
      setMsg("");
    } catch {
      setMsg("The microphone could not be used. Allow the microphone for this site and try again.");
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2" data-mic>
      {rec ? (
        <button type="button" className={`btn ${big}`} onClick={() => { rec.stop(); setRec(null); }}>Stop Recording ({secs} s)</button>
      ) : (
        <button type="button" className={`btn-ghost ${big}`} onClick={startRec}>Record with Microphone</button>
      )}
      {msg && <span className="text-sm font-semibold" role="status">{msg}</span>}
    </div>
  );
}

/* ---------- Background music (item 13) ---------- */
export type MusicChoice = { key: string; name: string; url: string };
export function MusicPanel({ music, current, apply, play, decode, onUpload }: { music: MusicChoice[]; current: E.Clip | null; apply: (c: E.Clip, what: string) => void; play: (c: E.Clip) => void; decode: (b: ArrayBuffer) => Promise<E.Clip>; onUpload: (bytes: ArrayBuffer, name: string) => Promise<void> }) {
  const [pick, setPick] = useState("");
  const [loaded, setLoaded] = useState<{ key: string; clip: E.Clip } | null>(null);
  const [mix, setMix] = useState<E.MusicMix>(E.MIX_PRESETS.medium);
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const getMusic = async () => {
    if (loaded?.key === pick) return loaded.clip;
    const m = music.find((x) => x.key === pick);
    if (!m) throw new Error("Choose the music first.");
    const r = await fetch(m.url);
    if (!r.ok) throw new Error("That music could not be opened.");
    const clip = await decode(await r.arrayBuffer());
    setLoaded({ key: pick, clip });
    return clip;
  };
  const go = (phone: boolean, keep: boolean) => start(async () => {
    try {
      if (!current) throw new Error("Open the voice recording first.");
      const mixed = E.mixMusic(current, await getMusic(), mix);
      if (keep) apply(mixed, `Music added (${music.find((x) => x.key === pick)?.name ?? "music"})`);
      else play(phone ? E.phoneQuality(mixed) : mixed);
      setMsg("");
    } catch (e) { setMsg((e as Error).message); }
  });
  const n = (k: keyof E.MusicMix, label: string, min: number, max: number, step: number) => (
    <label className="grid gap-1 text-sm font-semibold">{label}: {String(mix[k])}
      <input type="range" className="h-11 w-full" min={min} max={max} step={step} value={Number(mix[k])} onChange={(e) => setMix((m) => E.cleanMix({ ...m, [k]: Number(e.target.value) }))} />
    </label>
  );
  return (
    <div className="card grid gap-3 p-4" data-music>
      <h2 className="text-xl font-black">Background Music</h2>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm font-semibold">Music
          <select className="input min-h-12" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Choose…</option>
            {music.map((m) => <option key={m.key} value={m.key}>{m.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-semibold">Add Music (MP3 or WAV)
          <input className="input min-h-12" type="file" accept=".mp3,.wav,audio/mpeg,audio/wav" onChange={async (e) => { const f = e.target.files?.[0]; if (f) await onUpload(await f.arrayBuffer(), f.name.replace(/\.(mp3|wav)$/i, "")); }} />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(E.MIX_PRESETS) as (keyof typeof E.MIX_PRESETS)[]).map((p) => (
          <button key={p} type="button" className={`btn-ghost ${big}`} onClick={() => setMix(E.MIX_PRESETS[p])}>{E.MIX_PRESET_LABELS[p]}</button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {n("musicDb", "Music Volume (dB)", -40, 0, 1)}
        {n("duckDb", "Lower Under the Voice (dB)", 0, 30, 1)}
        {n("leadIn", "Lead-In (Seconds)", 0, 5, 0.1)}
        {n("tail", "Tail (Seconds)", 0, 5, 0.1)}
        {n("fadeIn", "Music Fade In (Seconds)", 0, 5, 0.1)}
        {n("fadeOut", "Music Fade Out (Seconds)", 0, 5, 0.1)}
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-6 w-6" checked={mix.loop} onChange={(e) => setMix((m) => ({ ...m, loop: e.target.checked }))} />Loop to Fit</label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={`btn-ghost ${big}`} disabled={pending} onClick={() => go(false, false)}>Preview Mix</button>
        <button type="button" className={`btn-ghost ${big}`} disabled={pending} onClick={() => go(true, false)}>Preview as a Caller Hears It</button>
        <button type="button" className={`btn ${big}`} disabled={pending} onClick={() => go(false, true)}>Add Music to the Recording</button>
      </div>
      <p className="text-sm text-muted">Lyria AI music is not built (it costs money). Price only: Google Lyria on Vertex AI, about $0.06 for each 30 seconds of music.</p>
      {msg && <p className="text-sm font-semibold" role="status">{msg}</p>}
    </div>
  );
}

/* ---------- A/B compare (item 28) ---------- */
export function CompareAB({ liveUrl, current, play, decode }: { liveUrl: string | null; current: E.Clip | null; play: (c: E.Clip) => void; decode: (b: ArrayBuffer) => Promise<E.Clip> }) {
  const [live, setLive] = useState<E.Clip | null>(null);
  const [msg, setMsg] = useState("");
  const a = useRef<HTMLCanvasElement>(null);
  const b = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const draw = (cv: HTMLCanvasElement | null, c: E.Clip | null, total: number) => {
      if (!cv) return;
      const w = cv.clientWidth, h = cv.clientHeight;
      cv.width = w; cv.height = h;
      const g = cv.getContext("2d")!;
      g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
      if (!c || !total) return;
      g.fillStyle = "#123d73";
      const cols = Math.max(1, Math.floor((E.seconds(c) / total) * w));
      E.waveformPeaks(c, cols).forEach((p, i) => g.fillRect(i, h / 2 - p.max * (h / 2 - 2), 1, Math.max(1, (p.max - p.min) * (h / 2 - 2))));
    };
    const total = Math.max(live ? E.seconds(live) : 0, current ? E.seconds(current) : 0);
    draw(a.current, live, total);
    draw(b.current, current, total);
  });
  if (!liveUrl) return null;
  return (
    <div className="card grid gap-2 p-4" data-compare-ab>
      <h2 className="text-xl font-black">Compare Live and New</h2>
      <div className="grid gap-2 sm:grid-cols-2">
        <div><p className="text-sm font-semibold">A: Live{live ? ` (${E.seconds(live).toFixed(2)} s)` : ""}</p><canvas ref={a} className="h-24 w-full rounded border border-line" role="img" aria-label="Waveform of the live recording" /></div>
        <div><p className="text-sm font-semibold">B: New{current ? ` (${E.seconds(current).toFixed(2)} s)` : ""}</p><canvas ref={b} className="h-24 w-full rounded border border-line" role="img" aria-label="Waveform of the new recording" /></div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={`btn-ghost ${big}`} onClick={async () => {
          try {
            const c = live ?? (await decode(await (await fetch(liveUrl)).arrayBuffer()));
            setLive(c);
            play(c);
          } catch { setMsg("The live recording could not be opened."); }
        }}>Play A (Live)</button>
        <button type="button" className={`btn-ghost ${big}`} onClick={() => current && play(current)}>Play B (New)</button>
      </div>
      {msg && <p className="text-sm font-semibold">{msg}</p>}
    </div>
  );
}

/* ---------- Call flow player (item 34) ---------- */
type Item = { kind: "play"; url: string; label: string } | { kind: "pause"; ms: number } | { kind: "say"; text: string } | { kind: "listen"; action: string; timeout: number } | { kind: "end"; text: string };
export function CallFlowPlayer({ screens }: { screens: { id: string; label: string }[] }) {
  const [screen, setScreen] = useState(screens[0]?.id ?? "menu");
  const [keys, setKeys] = useState("");
  const [steps, setSteps] = useState<{ at: string; items: Item[] }[]>([]);
  const [now, setNow] = useState("");
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const stopRef = useRef(false);
  const load = () => start(async () => {
    const r = await callFlowAction(screen, keys.split(/[\s,]+/).filter(Boolean));
    if (!r.ok) return setMsg(r.message);
    setSteps(r.steps as { at: string; items: Item[] }[]);
    setMsg("");
  });
  const playAll = async () => {
    stopRef.current = false;
    for (const s of steps) for (const it of s.items) {
      if (stopRef.current) return setNow("");
      if (it.kind === "play") {
        setNow(`Playing ${it.label}`);
        await new Promise<void>((res) => { const a = new Audio(it.url); a.onended = () => res(); a.onerror = () => res(); void a.play().catch(() => res()); });
      } else if (it.kind === "pause") { setNow(`Pause ${it.ms / 1000} s`); await new Promise((r) => setTimeout(r, it.ms)); }
      else if (it.kind === "say") {
        setNow(`Computer voice: ${it.text}`);
        // the browser's own voice stands in for the live Google voice (free; the sound is not the same)
        await new Promise<void>((res) => { if (!("speechSynthesis" in window)) return res(); const u = new SpeechSynthesisUtterance(it.text); u.onend = () => res(); u.onerror = () => res(); window.speechSynthesis.speak(u); });
      }
    }
    setNow("");
  };
  return (
    <div className="card grid gap-3 p-4" data-call-flow>
      <h2 className="text-xl font-black">Call Flow Player</h2>
      <p className="text-sm text-muted">Plays every recording a caller hears on a path, with the live pauses. It runs as a preview call: nothing is saved and nothing shows in the call log.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm font-semibold">Start On
          <select className="input min-h-12" value={screen} onChange={(e) => setScreen(e.target.value)}>
            {screens.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-semibold">Then Press (Keys, in Order)
          <input className="input min-h-12" value={keys} onChange={(e) => setKeys(e.target.value)} placeholder="1 2" inputMode="numeric" />
        </label>
        <button type="button" className={`btn-ghost ${big}`} disabled={pending} onClick={load}>Load the Path</button>
        {steps.length > 0 && <button type="button" className={`btn ${big}`} onClick={() => void playAll()}>Play All</button>}
        {now && <button type="button" className={`btn-ghost ${big}`} onClick={() => { stopRef.current = true; window.speechSynthesis?.cancel(); }}>Stop</button>}
      </div>
      {now && <p className="font-semibold" role="status">{now}</p>}
      {steps.map((s, i) => (
        <div key={i}>
          <p className="font-semibold">{s.at}</p>
          <ol className="ml-4 list-decimal text-sm">
            {s.items.map((it, j) => (
              <li key={j}>
                {it.kind === "play" && <span>Recording {it.label} <audio controls preload="none" src={it.url} className="inline-block h-8 align-middle" aria-label={`Play ${it.label}`} /></span>}
                {it.kind === "pause" && <span>Pause {it.ms / 1000} s</span>}
                {it.kind === "say" && <span>Computer voice: &ldquo;{it.text}&rdquo;</span>}
                {it.kind === "listen" && <span>Waits {it.timeout} s for a key</span>}
                {it.kind === "end" && <span>{it.text}</span>}
              </li>
            ))}
          </ol>
        </div>
      ))}
      {msg && <p className="text-sm font-semibold">{msg}</p>}
    </div>
  );
}
