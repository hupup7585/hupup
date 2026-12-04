"use client";

import { useState, useTransition } from "react";
import { moreAction, type MoreResult } from "./actions";

export type ToolField = { name: string; label: string; options?: { value: string; label: string }[]; placeholder?: string; wide?: boolean };

/** One small form for a More Payment Tools action: its fields, one button, the result. Nothing is sent to customers. */
export default function ToolForm({ tool, button, fields = [], hidden = {}, confirm }: { tool: string; button: string; fields?: ToolField[]; hidden?: Record<string, string | number>; confirm?: string }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.name, f.options?.[0]?.value ?? ""])));
  const [msg, setMsg] = useState<MoreResult | null>(null);
  const [pending, start] = useTransition();
  const submit = () => {
    if (confirm && !window.confirm(confirm)) return;
    start(async () => {
      const r = await moreAction(tool, { ...Object.fromEntries(Object.entries(hidden).map(([k, x]) => [k, String(x)])), ...v });
      setMsg(r);
      if (r.ok) setTimeout(() => location.reload(), 900);
    });
  };
  return (
    <div className="space-y-2" data-tool-form={tool}>
      {fields.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-3">
          {fields.map((f) => (
            <label key={f.name} className={`block ${f.wide ? "sm:col-span-3" : ""}`}>
              <span className="label">{f.label}</span>
              {f.options ? (
                <select className="input" value={v[f.name]} onChange={(e) => setV({ ...v, [f.name]: e.target.value })}>
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input className="input" value={v[f.name]} placeholder={f.placeholder} onChange={(e) => setV({ ...v, [f.name]: e.target.value })} />
              )}
            </label>
          ))}
        </div>
      )}
      <button type="button" className="btn-secondary" disabled={pending} onClick={submit}>
        {pending ? "Working..." : button}
      </button>
      {msg && <p className={`text-sm font-semibold ${msg.ok ? "text-[#1F7A3A]" : "text-[#B42318]"}`}>{msg.message}</p>}
    </div>
  );
}
