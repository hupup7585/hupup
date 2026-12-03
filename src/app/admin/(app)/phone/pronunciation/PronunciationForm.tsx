"use client";

import { useState, useTransition } from "react";
import { savePronunciationsAction, undoPronunciationsAction, type PronResult } from "./actions";
import type { Pronunciation } from "@/lib/pronunciation";
import Segmented from "@/components/Segmented";

/** Item 73 (new plan, Abraham, Dec 2, 2026): add, edit, remove, reorder and turn off pronunciations. Owner only. */
export default function PronunciationForm({ initial }: { initial: Pronunciation[] }) {
  const [list, setList] = useState<Pronunciation[]>(initial);
  const [msg, setMsg] = useState<PronResult | null>(null);
  const [pending, start] = useTransition();
  const set = (i: number, p: Partial<Pronunciation>) => setList((l) => l.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const move = (i: number, d: -1 | 1) =>
    setList((l) => {
      const j = i + d;
      if (j < 0 || j >= l.length) return l;
      const n = [...l];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  const run = (f: () => Promise<PronResult>) =>
    start(async () => {
      const r = await f();
      setMsg(r);
      if (r.ok && r.message !== "No changes.") location.reload();
    });
  return (
    <div className="space-y-3" data-pronunciations>
      {list.map((p, i) => (
        <div key={i} className={`flex flex-wrap items-end gap-2 ${p.on ? "" : "opacity-70"}`} data-pronunciation-row>
          <label className="block">
            <span className="label">As Written</span>
            <input className="input" value={p.written} maxLength={60} onChange={(e) => set(i, { written: e.target.value })} />
          </label>
          <label className="block">
            <span className="label">How the Voice Says It</span>
            <input className="input" value={p.spoken} maxLength={60} onChange={(e) => set(i, { spoken: e.target.value })} />
          </label>
          <span className="flex items-center pb-2"><Segmented on={p.on} onChange={(v) => set(i, { on: v })} ariaLabel={`${p.written || "Word"} on or off`} /></span>
          <span className="flex gap-1 pb-1">
            <button type="button" className="btn-ghost px-2 py-1 text-sm" disabled={i === 0} onClick={() => move(i, -1)}>Move Up</button>
            <button type="button" className="btn-ghost px-2 py-1 text-sm" disabled={i === list.length - 1} onClick={() => move(i, 1)}>Move Down</button>
            <button type="button" className="px-2 text-sm font-semibold text-coral underline" onClick={() => setList((l) => l.filter((_, j) => j !== i))}>Remove</button>
          </span>
        </div>
      ))}
      <button type="button" className="btn-ghost" onClick={() => setList((l) => [...l, { written: "", spoken: "", on: true }])}>Add a Word</button>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-dark" disabled={pending} onClick={() => run(() => savePronunciationsAction(list))}>{pending ? "Saving..." : "Save the List"}</button>
        <button type="button" className="text-sm font-bold underline" disabled={pending} onClick={() => run(() => undoPronunciationsAction())} data-undo-pronunciation>Undo the Last Change</button>
        {msg && <span role="status" className={`text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral"}`}>{msg.message}</span>}
      </div>
    </div>
  );
}
