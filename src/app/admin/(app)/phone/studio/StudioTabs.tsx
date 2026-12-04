"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RULE_LABEL, type Schedule, type ScheduleRule } from "@/lib/studio/schedule";
import { markHallListBuiltAction, saveHallKeysAction, saveSchedulesAction } from "./actions";

/** Recording Studio tabs (stage 5): the schedule editor (item 35) and the hall key numbers (item 17). */
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Shabbos"];
type SlotRecs = { key: string; label: string; recs: { id: number; name: string }[] };

const blankRule = (kind: ScheduleRule["kind"]): ScheduleRule =>
  kind === "range" ? { kind, from: "", to: "" } : kind === "summer" ? { kind, from: "06-15", to: "09-01" } : kind === "weekdays" ? { kind, days: [] } : { kind };

export function ScheduleEditor({ initial, slots }: { initial: Schedule[]; slots: SlotRecs[] }) {
  const [rows, setRows] = useState<Schedule[]>(initial);
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  const upd = (i: number, p: Partial<Schedule>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const save = () => start(async () => {
    const r = await saveSchedulesAction(rows);
    setMsg(r.ok ? `Saved ${r.count} rules.` : r.message);
    if (r.ok) router.refresh();
  });
  return (
    <div className="grid gap-3" data-studio-schedule-editor>
      {rows.map((s, i) => {
        const recs = slots.find((x) => x.key === s.slot)?.recs ?? [];
        return (
          <fieldset key={i} className="card grid gap-2 p-3 sm:grid-cols-2">
            <legend className="font-bold">Rule {i + 1}</legend>
            <label className="grid gap-1 text-sm font-semibold">Line
              <select className="input min-h-12" value={s.slot} onChange={(e) => upd(i, { slot: e.target.value, recordingId: 0 })}>
                <option value="">Choose a Line…</option>
                {slots.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-semibold">Recording
              <select className="input min-h-12" value={s.recordingId || ""} onChange={(e) => upd(i, { recordingId: Number(e.target.value) })}>
                <option value="">Choose a Recording…</option>
                {recs.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-semibold">When
              <select className="input min-h-12" value={s.rule.kind} onChange={(e) => upd(i, { rule: blankRule(e.target.value as ScheduleRule["kind"]) })}>
                {(Object.keys(RULE_LABEL) as ScheduleRule["kind"][]).map((k) => <option key={k} value={k}>{RULE_LABEL[k]}</option>)}
              </select>
            </label>
            {s.rule.kind === "range" && (
              <div className="flex flex-wrap gap-2">
                <label className="grid gap-1 text-sm font-semibold">From<input type="date" className="input min-h-12" value={s.rule.from} onChange={(e) => upd(i, { rule: { ...(s.rule as { kind: "range"; from: string; to: string }), from: e.target.value } })} /></label>
                <label className="grid gap-1 text-sm font-semibold">To<input type="date" className="input min-h-12" value={s.rule.to} onChange={(e) => upd(i, { rule: { ...(s.rule as { kind: "range"; from: string; to: string }), to: e.target.value } })} /></label>
              </div>
            )}
            {s.rule.kind === "summer" && (
              <div className="flex flex-wrap gap-2">
                <label className="grid gap-1 text-sm font-semibold">From (Month-Day, Like 06-15)<input className="input min-h-12 w-28" pattern="\d{2}-\d{2}" value={s.rule.from} onChange={(e) => upd(i, { rule: { ...(s.rule as { kind: "summer"; from: string; to: string }), from: e.target.value } })} /></label>
                <label className="grid gap-1 text-sm font-semibold">To (Month-Day, Like 09-01)<input className="input min-h-12 w-28" pattern="\d{2}-\d{2}" value={s.rule.to} onChange={(e) => upd(i, { rule: { ...(s.rule as { kind: "summer"; from: string; to: string }), to: e.target.value } })} /></label>
              </div>
            )}
            {s.rule.kind === "weekdays" && (
              <div className="flex flex-wrap gap-2">
                {DAYS.map((d, n) => {
                  const days = (s.rule as { kind: "weekdays"; days: number[] }).days;
                  return <label key={d} className="flex items-center gap-1 text-sm"><input type="checkbox" className="h-6 w-6" checked={days.includes(n)} onChange={(e) => upd(i, { rule: { kind: "weekdays", days: e.target.checked ? [...days, n] : days.filter((x) => x !== n) } })} /> {d}</label>;
                })}
              </div>
            )}
            <div className="flex gap-2 sm:col-span-2">
              <button type="button" className="btn-ghost min-h-12" onClick={() => setRows((r) => r.filter((_, j) => j !== i))}>Remove Rule</button>
            </div>
          </fieldset>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-ghost min-h-12" onClick={() => setRows((r) => [...r, { id: `s${Date.now()}`, slot: "", recordingId: 0, rule: { kind: "chanukah" } }])}>Add a Rule</button>
        <button type="button" className="btn-dark min-h-12" onClick={save} disabled={pending}>{pending ? "Saving…" : "Save Schedule"}</button>
      </div>
      {msg && <p className="font-semibold" role="status">{msg}</p>}
    </div>
  );
}

export function HallKeysEditor({ halls }: { halls: { id: number; name: string; key: number }[] }) {
  const [keys, setKeys] = useState<Record<string, number>>(Object.fromEntries(halls.map((h) => [String(h.id), h.key])));
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div className="grid gap-2" data-studio-hall-keys>
      <ul className="grid gap-1 sm:grid-cols-2">
        {halls.map((h) => (
          <li key={h.id} className="flex items-center gap-2">
            <label className="flex flex-1 items-center justify-between gap-2 text-sm font-semibold">{h.name}
              <input className="input min-h-12 w-20" type="number" min={1} max={99} value={keys[String(h.id)] ?? ""} onChange={(e) => setKeys((k) => ({ ...k, [String(h.id)]: Number(e.target.value) }))} />
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-dark min-h-12" disabled={pending} onClick={() => start(async () => {
          const r = await saveHallKeysAction(keys);
          setMsg(r.ok ? "Key numbers saved." : r.message);
          if (r.ok) router.refresh();
        })}>Save Key Numbers</button>
      </div>
      {msg && <p className="font-semibold" role="status">{msg}</p>}
    </div>
  );
}

export function MarkListMade({ id, fingerprint }: { id: string; fingerprint: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const router = useRouter();
  return (
    <span className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn-ghost min-h-12" disabled={pending} onClick={() => start(async () => {
        const r = await markHallListBuiltAction(id, fingerprint);
        if (!r.ok) setMsg(r.message);
        else router.refresh();
      })}>Mark as Recorded</button>
      {msg && <span className="text-sm" role="status">{msg}</span>}
    </span>
  );
}
