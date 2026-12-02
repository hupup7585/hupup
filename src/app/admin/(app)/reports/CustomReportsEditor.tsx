"use client";

import { useState, useTransition } from "react";
import { saveCustomReportsAction, undoCustomReportsAction, type ReportsResult } from "./actions";
import type { CustomReport } from "@/lib/custom-reports"; // type only: that file uses server code

// the same id rule as newReportId in src/lib/custom-reports.ts (kept here so this screen loads no server code)
const newReportId = (name: string, taken: string[]) => {
  const base = `r_${name.replace(/\s+/g, " ").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30) || "report"}`;
  let id = base;
  for (let i = 2; taken.includes(id); i++) id = `${base}_${i}`;
  return id;
};

type Base = { id: string; title: string; columns: string[] };

/** Item 71 (new plan, Abraham, Dec 2, 2026): add, edit, remove, reorder and turn off the Owner's reports. Owner only. */
/**
 * `books` (item 71, Bookkeeping part): the same list on Bookkeeping > Reports, with its own save and undo; no status
 * filter, and who may download follows Bookkeeping access.
 */
export default function CustomReportsEditor({ initial, bases, statuses, roleNames, books }: { initial: CustomReport[]; bases: Base[]; statuses: { id: string; name: string }[]; roleNames: Record<string, string>; books?: { save: (l: CustomReport[]) => Promise<ReportsResult>; undo: () => Promise<ReportsResult> } }) {
  const [list, setList] = useState<CustomReport[]>(initial);
  const [msg, setMsg] = useState<ReportsResult | null>(null);
  const [pending, start] = useTransition();
  const set = (i: number, p: Partial<CustomReport>) => setList((l) => l.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const move = <T,>(arr: T[], i: number, d: -1 | 1): T[] => {
    const j = i + d;
    if (j < 0 || j >= arr.length) return arr;
    const n = [...arr];
    [n[i], n[j]] = [n[j], n[i]];
    return n;
  };
  const run = (f: () => Promise<ReportsResult>) =>
    start(async () => {
      const r = await f();
      setMsg(r);
      if (r.ok && r.message !== "No changes.") location.reload();
    });
  return (
    <div className="space-y-4" data-custom-reports>
      {list.map((r, i) => {
        const base = bases.find((b) => b.id === r.base) ?? bases[0];
        const left = base.columns.filter((c) => !r.columns.includes(c));
        return (
          <div key={r.id} className={`card p-4 ${r.on ? "" : "opacity-70"}`} data-custom-report={r.id}>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block">
                <span className="label">Name</span>
                <input className="input" value={r.name} maxLength={60} onChange={(e) => set(i, { name: e.target.value })} />
              </label>
              <label className="block">
                <span className="label">Starts From</span>
                <select className="input" value={r.base} onChange={(e) => set(i, { base: e.target.value, columns: bases.find((b) => b.id === e.target.value)?.columns ?? [] })}>
                  {bases.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
                </select>
              </label>
              {!books && (r.base === "bookings" || r.base === "payments") && (
                <label className="block">
                  <span className="label">Status</span>
                  <select className="input" value={r.status} onChange={(e) => set(i, { status: e.target.value })}>
                    <option value="">Any</option>
                    {statuses.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
              )}
            </div>
            <div className="mt-3">
              <span className="label">Columns, in Order</span>
              <ol className="space-y-1">
                {r.columns.map((c, k) => (
                  <li key={c} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="min-w-[10rem]">{c}</span>
                    <button type="button" className="btn-ghost px-2 py-0.5 text-xs" disabled={k === 0} onClick={() => set(i, { columns: move(r.columns, k, -1) })}>Move Up</button>
                    <button type="button" className="btn-ghost px-2 py-0.5 text-xs" disabled={k === r.columns.length - 1} onClick={() => set(i, { columns: move(r.columns, k, 1) })}>Move Down</button>
                    <button type="button" className="px-1 text-xs font-semibold text-coral underline" onClick={() => set(i, { columns: r.columns.filter((x) => x !== c) })}>Remove</button>
                  </li>
                ))}
              </ol>
              {left.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {left.map((c) => (
                    <button key={c} type="button" className="rounded-full border border-line px-2 py-0.5 text-xs" onClick={() => set(i, { columns: [...r.columns, c] })}>+ {c}</button>
                  ))}
                </div>
              )}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
              <span>Who May Download It: {books ? "whoever may use Bookkeeping" : `${roleNames.owner} always`}</span>
              {!books && (["secretary", "delivery"] as const).map((role) => (
                <label key={role} className="flex items-center gap-1">
                  <input type="checkbox" checked={r.roles.includes(role)} onChange={(e) => set(i, { roles: e.target.checked ? [...r.roles, role] : r.roles.filter((x) => x !== role) })} /> {roleNames[role]}
                </label>
              ))}
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={r.on} onChange={(e) => set(i, { on: e.target.checked })} /> On
              </label>
              <span className="ml-auto flex gap-1">
                <button type="button" className="btn-ghost px-2 py-1 text-sm" disabled={i === 0} onClick={() => setList((l) => move(l, i, -1))}>Move Up</button>
                <button type="button" className="btn-ghost px-2 py-1 text-sm" disabled={i === list.length - 1} onClick={() => setList((l) => move(l, i, 1))}>Move Down</button>
                <button type="button" className="px-2 text-sm font-semibold text-coral underline" onClick={() => setList((l) => l.filter((_, j) => j !== i))}>Remove</button>
              </span>
            </div>
          </div>
        );
      })}
      <button type="button" className="btn-ghost" onClick={() => setList((l) => [...l, { id: newReportId(`report ${l.length + 1}`, l.map((x) => x.id)), name: "", base: bases[0].id, columns: [...bases[0].columns], status: "", roles: ["owner"], on: true }])}>Add a Report</button>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-dark" disabled={pending} onClick={() => run(() => (books ? books.save(list) : saveCustomReportsAction(list)))}>{pending ? "Saving..." : "Save the Reports"}</button>
        <button type="button" className="text-sm font-bold underline" disabled={pending} onClick={() => run(() => (books ? books.undo() : undoCustomReportsAction()))} data-undo-reports>Undo the Last Change</button>
        {msg && <span role="status" className={`text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral"}`}>{msg.message}</span>}
      </div>
    </div>
  );
}
