"use client";

import { useState, useTransition } from "react";
import { saveBooksOptionsAction, undoBooksOptionsAction, type BooksOptionsResult } from "./books-options-actions";
import type { FormOption } from "@/lib/books-options";

/** Books deep check (Dec 3, 2026): one choice per open Books question; the first choice is today's. Owner only. */
export default function BooksOptionsForm({ options, initial, accountant }: { options: FormOption[]; initial: Record<string, string>; accountant: string[] }) {
  const [v, setV] = useState<Record<string, string>>(initial);
  const [ok, setOk] = useState<string[]>(accountant);
  const [msg, setMsg] = useState<BooksOptionsResult | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<BooksOptionsResult>) =>
    start(async () => {
      const r = await fn();
      setMsg(r);
      if (r.ok && r.message !== "No changes.") location.reload();
    });
  return (
    <div className="space-y-3" data-books-options>
      <div className="grid gap-3 sm:grid-cols-2">
        {options.filter((o) => !o.showWhen || (v[o.showWhen[0]] ?? "") === o.showWhen[1]).map((o) => (
          <label key={o.key} className="block" data-books-option={o.key}>
            <span className="label">{o.label}</span>
            {o.text ? (
              <textarea className="input" rows={o.text.rows} placeholder={o.text.placeholder} value={v[o.key] ?? ""} onChange={(e) => setV({ ...v, [o.key]: e.target.value })} />
            ) : (
              <select className="input" value={v[o.key] ?? ""} onChange={(e) => setV({ ...v, [o.key]: e.target.value })}>
                {(o.choices ?? []).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            )}
            <span className="mt-1 block text-xs text-muted">{o.help}</span>
            {o.accountant && (
              <span className="mt-1 flex items-center gap-2 text-xs">
                <input type="checkbox" checked={ok.includes(o.key)} onChange={(e) => setOk(e.target.checked ? [...ok, o.key] : ok.filter((k) => k !== o.key))} />
                The Accountant Said OK
              </span>
            )}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-dark" disabled={pending} onClick={() => run(() => saveBooksOptionsAction(v, ok))}>{pending ? "Saving..." : "Save"}</button>
        <button type="button" className="text-sm font-bold underline" disabled={pending} onClick={() => run(() => undoBooksOptionsAction())} data-undo-books-options>Undo the Last Change</button>
        {msg && <span role="status" className={`text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral"}`}>{msg.message}</span>}
      </div>
    </div>
  );
}
