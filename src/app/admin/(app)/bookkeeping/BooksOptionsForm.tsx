"use client";

import { useState, useTransition } from "react";
import { saveBooksOptionsAction, undoBooksOptionsAction, type BooksOptionsResult } from "./books-options-actions";
import type { FormOption } from "@/lib/books-options";

/** Books deep check (Dec 3, 2026): one choice per open Books question; the first choice is today's (the default). Owner only. */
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
          <div key={o.key} className="block" data-books-option={o.key}>
            <span className="label">{o.label}</span>
            {o.text ? (
              <textarea className="input" aria-label={o.label} rows={o.text.rows} placeholder={o.text.placeholder} value={v[o.key] ?? ""} onChange={(e) => setV({ ...v, [o.key]: e.target.value })} />
            ) : (
              // Addendum 2 (Abraham, Dec 2, 2026): every choice on the screen, the one on now and the default marked
              <span className="block space-y-1 rounded border border-line p-2" role="radiogroup" aria-label={o.label}>
                {(o.choices ?? []).map((c, i) => (
                  <span key={c.value} className="flex items-start gap-2 text-sm" data-books-choice={c.value}>
                    <input type="radio" name={o.key} value={c.value} checked={(v[o.key] ?? "") === c.value} onChange={() => setV({ ...v, [o.key]: c.value })} aria-label={c.label} />
                    <span>
                      {c.label}
                      {i === 0 && <span className="ml-1 text-xs font-bold text-muted" data-default-choice>(Default)</span>}
                      {(initial[o.key] ?? "") === c.value && <span className="ml-1 text-xs font-bold text-[#13895C]" data-on-now>(On Now)</span>}
                      {c.note && <span className="block text-xs text-muted">{c.note}</span>}
                    </span>
                  </span>
                ))}
              </span>
            )}
            {o.text && (
              <span className="mt-1 block text-xs text-muted" data-text-now>
                Default: empty (off). Now: {(initial[o.key] ?? "").trim() ? "set" : "empty (off)"}.
              </span>
            )}
            <span className="mt-1 block text-xs text-muted">{o.help}</span>
            {o.accountant && (
              <span className="mt-1 flex items-center gap-2 text-xs">
                <input type="checkbox" checked={ok.includes(o.key)} onChange={(e) => setOk(e.target.checked ? [...ok, o.key] : ok.filter((k) => k !== o.key))} />
                The Accountant Said OK
              </span>
            )}
          </div>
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
