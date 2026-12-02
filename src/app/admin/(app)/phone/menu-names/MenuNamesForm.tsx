"use client";

import { useState, useTransition } from "react";
import { saveMenuNamesAction, type MenuNamesResult } from "./actions";

export function MenuNamesForm({ rows }: { rows: { id: string; plain: string; current: string; steps: number }[] }) {
  const [msg, setMsg] = useState<MenuNamesResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <form action={(fd) => start(async () => setMsg(await saveMenuNamesAction(fd)))} className="space-y-3" data-menu-names>
      <div className="grid gap-x-6 gap-y-2 md:grid-cols-2">
        {rows.map((r) => (
          <label key={r.id} className="block">
            <span className="label">{r.plain}</span>
            <input className="input" name={`name:${r.id}`} defaultValue={r.current} maxLength={60} placeholder={r.plain} data-menu-id={r.id} />
          </label>
        ))}
      </div>
      <button className="btn-dark" disabled={pending}>Save Menu Names</button>
      {msg && <p className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`} role="status">{msg.message}</p>}
    </form>
  );
}
