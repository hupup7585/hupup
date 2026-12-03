"use client";

import { useState, useTransition } from "react";
import { createStaffKeyAction, revokeStaffKeyAction, type StaffKeyResult } from "./actions";

type Scope = { id: string; label: string; kinds: string[] };
type Row = { id: number; staffName: string | null; label: string; kind: string; scopes: string[]; keyPrefix: string; createdAt: string; lastUsedAt: string | null; revokedAt: string | null };

export default function StaffKeysForm({ staff, scopes, rows }: { staff: { id: number; name: string }[]; scopes: Scope[]; rows: Row[] }) {
  const [v, setV] = useState({ userId: staff[0]?.id ?? 0, label: "", kind: "delivery", scopes: ["deliveries:read"] as string[] });
  const [msg, setMsg] = useState<StaffKeyResult | null>(null);
  const [pending, start] = useTransition();
  const shown = scopes.filter((s) => s.kinds.includes(v.kind));
  const toggle = (id: string) => setV({ ...v, scopes: v.scopes.includes(id) ? v.scopes.filter((x) => x !== id) : [...v.scopes, id] });
  const scopeLabel = (id: string) => scopes.find((s) => s.id === id)?.label ?? id;
  return (
    <div className="space-y-5">
      <div className="card space-y-4 p-5" data-staff-key-form>
        <h2 className="text-lg font-bold">Make a Key</h2>
        <label className="block max-w-sm">
          <span className="label">Staff Member</span>
          <select className="input" value={v.userId} onChange={(e) => setV({ ...v, userId: Number(e.target.value) })}>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <label className="block max-w-sm">
          <span className="label">Key Name</span>
          <input className="input" value={v.label} maxLength={80} placeholder="For example: Yossi's phone" onChange={(e) => setV({ ...v, label: e.target.value })} />
        </label>
        <fieldset>
          <legend className="label">Kind of Key</legend>
          <label className="mr-4 inline-flex items-center gap-2">
            <input type="radio" name="kind" checked={v.kind === "delivery"} onChange={() => setV({ ...v, kind: "delivery", scopes: v.scopes.filter((x) => scopes.find((s) => s.id === x)?.kinds.includes("delivery")) })} /> Driver (No Prices or Payments)
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="radio" name="kind" checked={v.kind === "office"} onChange={() => setV({ ...v, kind: "office" })} /> Office
          </label>
        </fieldset>
        <fieldset>
          <legend className="label">What It May Do</legend>
          <div className="grid gap-1.5">
            {shown.map((s) => (
              <label key={s.id} className="inline-flex items-center gap-2">
                <input type="checkbox" checked={v.scopes.includes(s.id)} onChange={() => toggle(s.id)} /> {s.label}
              </label>
            ))}
          </div>
          <p className="mt-1 text-xs text-muted">The staff member also needs the same screen ticked in Staff, Roles, as in Admin. Nothing a key does can charge, refund, void or delete.</p>
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn-dark"
            disabled={pending || !staff.length}
            data-make-staff-key
            onClick={() =>
              start(async () => {
                const r = await createStaffKeyAction({ ...v, scopes: v.scopes.filter((x) => shown.some((s) => s.id === x)) });
                setMsg(r);
                if (r.ok) setV({ ...v, label: "" });
              })
            }
          >
            {pending ? "Making..." : "Make Key"}
          </button>
          {msg && <span role="status" className={`text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral"}`}>{msg.message}</span>}
        </div>
        {msg?.key && (
          <div className="rounded-lg border border-[#13895C] p-3" data-new-staff-key>
            <span className="label">New Key (Shown Once)</span>
            <input className="input font-mono" readOnly value={msg.key} aria-label="New Key" onFocus={(e) => e.currentTarget.select()} />
          </div>
        )}
      </div>

      <div className="card p-5" data-staff-key-list>
        <h2 className="mb-3 text-lg font-bold">Keys</h2>
        {!rows.length && <p className="text-muted">No keys yet.</p>}
        <ul className="grid gap-3">
          {rows.map((r) => (
            <li key={r.id} className="rounded-lg border border-[#E5E7EB] p-3" data-staff-key={r.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <b>{r.label}</b> ({r.staffName ?? "Removed Staff Member"}, {r.kind === "office" ? "Office" : "Driver"}) <span className="font-mono text-sm text-muted">{r.keyPrefix}...</span>
                </div>
                {r.revokedAt ? (
                  <span className="rounded-full bg-[#FDECEA] px-2 py-0.5 text-xs font-bold text-coral">Revoked</span>
                ) : (
                  <button
                    type="button"
                    className="text-sm font-bold text-coral underline"
                    disabled={pending}
                    data-revoke-staff-key={r.id}
                    onClick={() => {
                      if (!confirm(`Revoke the key "${r.label}"? It stops working at once.`)) return;
                      start(async () => setMsg(await revokeStaffKeyAction(r.id)));
                    }}
                  >
                    Revoke
                  </button>
                )}
              </div>
              <p className="mt-1 text-sm text-muted">{r.scopes.map(scopeLabel).join(", ")}</p>
              <p className="text-xs text-muted">
                Made {new Date(r.createdAt).toLocaleString("en-US", { timeZone: "America/New_York" })}. Last used {r.lastUsedAt ? new Date(r.lastUsedAt).toLocaleString("en-US", { timeZone: "America/New_York" }) : "never"}.
                {r.revokedAt ? ` Revoked ${new Date(r.revokedAt).toLocaleString("en-US", { timeZone: "America/New_York" })}.` : ""}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
