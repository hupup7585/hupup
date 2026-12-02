"use client";

import { useState, useTransition } from "react";
import { saveStatusListsAction, undoStatusListsAction, type StatusesResult } from "./actions";
import { newStatusId, type StatusEntry, type StatusGroup } from "@/lib/status-lists";

type Group = { id: StatusGroup; title: string; help: string; entries: (StatusEntry & { shown: string })[] };

/** Item 44 (new plan, Abraham, Dec 2, 2026): reorder, turn off and add statuses, stages and conditions. Owner only. */
export default function StatusListsEditor({ groups }: { groups: Group[] }) {
  const [lists, setLists] = useState(() => Object.fromEntries(groups.map((g) => [g.id, g.entries])) as Record<StatusGroup, Group["entries"]>);
  const [adding, setAdding] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<StatusesResult | null>(null);
  const [pending, start] = useTransition();
  const edit = (g: StatusGroup, f: (l: Group["entries"]) => Group["entries"]) => setLists((x) => ({ ...x, [g]: f(x[g]) }));
  const move = (g: StatusGroup, i: number, d: -1 | 1) =>
    edit(g, (l) => {
      const j = i + d;
      if (j < 0 || j >= l.length) return l;
      const n = [...l];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  const run = (f: () => Promise<StatusesResult>) =>
    start(async () => {
      const r = await f();
      setMsg(r);
      if (r.ok && r.message !== "No changes.") location.reload();
    });
  return (
    <div className="space-y-5" data-status-lists>
      {groups.map((g) => (
        <section key={g.id} className="card p-4" data-status-group={g.id}>
          <h2 className="text-lg font-black">{g.title}</h2>
          <p className="mb-3 text-sm text-muted">{g.help}</p>
          <ul className="divide-y divide-line">
            {lists[g.id].map((e, i) => (
              <li key={e.id} className={`flex flex-wrap items-center gap-2 py-2 ${e.on ? "" : "opacity-70"}`} data-status-entry={e.id}>
                {e.extra || g.id === "condition" ? (
                  <input className="input max-w-[14rem]" value={e.name ?? ""} maxLength={40} aria-label="Name" onChange={(ev) => edit(g.id, (l) => l.map((x, j) => (j === i ? { ...x, name: ev.target.value } : x)))} />
                ) : (
                  <b className="min-w-[10rem]">{e.shown}</b>
                )}
                {e.extra && <span className="rounded-full bg-[#FFF4D6] px-2 py-0.5 text-xs font-bold text-[#8A5A00]" data-needs-connect>Needs Claude to Connect</span>}
                {e.locked ? (
                  <span className="text-xs text-muted" data-locked>Locked: {e.locked}</span>
                ) : (
                  <label className="flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={e.on} onChange={(ev) => edit(g.id, (l) => l.map((x, j) => (j === i ? { ...x, on: ev.target.checked } : x)))} /> On
                  </label>
                )}
                <span className="ml-auto flex gap-1">
                  <button type="button" className="btn-ghost px-2 py-1 text-sm" disabled={i === 0} onClick={() => move(g.id, i, -1)} aria-label={`Move ${e.shown} up`}>Move Up</button>
                  <button type="button" className="btn-ghost px-2 py-1 text-sm" disabled={i === lists[g.id].length - 1} onClick={() => move(g.id, i, 1)} aria-label={`Move ${e.shown} down`}>Move Down</button>
                  {e.extra && (
                    <button type="button" className="px-2 text-sm font-semibold text-coral underline" onClick={() => edit(g.id, (l) => l.filter((x) => x.id !== e.id))}>Remove</button>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label className="block">
              <span className="label">Add an Entry</span>
              <input className="input" value={adding[g.id] ?? ""} maxLength={40} placeholder="For example Set up done" onChange={(ev) => setAdding({ ...adding, [g.id]: ev.target.value })} />
            </label>
            <button
              type="button"
              className="btn-ghost"
              disabled={!(adding[g.id] ?? "").trim()}
              onClick={() => {
                const name = (adding[g.id] ?? "").trim();
                edit(g.id, (l) => [...l, { id: newStatusId(name, l.map((x) => x.id)), name, shown: name, on: true, extra: true }]);
                setAdding({ ...adding, [g.id]: "" });
              }}
            >
              Add
            </button>
          </div>
        </section>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-dark" disabled={pending} onClick={() => run(() => saveStatusListsAction(lists))} data-save-statuses>{pending ? "Saving..." : "Save the Lists"}</button>
        <button type="button" className="text-sm font-bold underline" disabled={pending} onClick={() => run(() => undoStatusListsAction())} data-undo-statuses>Undo the Last Change</button>
        {msg && <span role="status" className={`text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral"}`}>{msg.message}</span>}
      </div>
    </div>
  );
}
