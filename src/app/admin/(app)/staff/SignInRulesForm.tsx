"use client";

import { useState, useTransition } from "react";
import { saveSignInRulesAction, undoSignInRulesAction, type SignInForm, type SignInResult } from "./sign-in-actions";
import type { SignInWay } from "@/lib/sign-in-rules";

/** Item 64 (new plan, Abraham, Dec 2, 2026): sign-in numbers and the ways each role may sign in. Owner only. */
export default function SignInRulesForm({ initial, roles, ways }: { initial: SignInForm; roles: { id: string; name: string }[]; ways: { id: SignInWay; name: string }[] }) {
  const [f, setF] = useState<SignInForm>(initial);
  const [msg, setMsg] = useState<SignInResult | null>(null);
  const [pending, start] = useTransition();
  const num = (k: "lockMinutes" | "codeMinutes" | "codeTries" | "sessionHours" | "codeSends" | "passTries" | "codeTriesDay" | "passwordMin", label: string, help: string) => (
    <label className="block">
      <span className="label">{label}</span>
      <input className="input" inputMode="numeric" value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
      <span className="mt-1 block text-xs text-muted">{help}</span>
    </label>
  );
  const run = (fn: () => Promise<SignInResult>) =>
    start(async () => {
      const r = await fn();
      setMsg(r);
      if (r.ok) location.reload();
    });
  return (
    <div className="space-y-4" data-sign-in-rules>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {num("passTries", "Wrong Passwords Before the Lock", "In a row. 3 to 20. Today 5.")}
        {num("lockMinutes", "Lock Minutes After Wrong Passwords", "5 to 120. Today 15.")}
        {num("codeTriesDay", "Wrong Codes a Day Before a 24-hour Lock", "5 to 100. Today 20.")}
        {num("codeMinutes", "Minutes a Code Works", "5 to 30. Today 10.")}
        {num("codeTries", "Wrong Tries for One Code", "3 to 10. Today 5.")}
        {num("codeSends", "Codes per 10 Minutes", "How many codes one person can ask for in 10 minutes. 3 to 10. Today 5.")}
        {num("sessionHours", "Hours a Sign-in Lasts", "1 to 24. Today 12 (kept devices stay signed in).")}
        {num("passwordMin", "Shortest Password", "Characters. 10 to 64. Today 10. Passwords already set keep working.")}
      </div>
      <div className="space-y-2">
        {roles.map((r) => (
          <div key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1" data-sign-in-ways={r.id}>
            <b className="w-32">{r.name}</b>
            {ways.map((w) => (
              <label key={w.id} className="flex items-center gap-1 text-sm">
                <input
                  type="checkbox"
                  checked={(f.ways[r.id] ?? []).includes(w.id)}
                  onChange={(e) => setF({ ...f, ways: { ...f.ways, [r.id]: e.target.checked ? [...(f.ways[r.id] ?? []), w.id] : (f.ways[r.id] ?? []).filter((x) => x !== w.id) } })}
                />
                {w.name}
              </label>
            ))}
          </div>
        ))}
        <p className="text-xs text-muted">Locked: the Owner may always sign in every way, so the Owner is never locked out; passwords never need fewer than 10 characters. Each role keeps at least one way.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-dark" disabled={pending} onClick={() => run(() => saveSignInRulesAction(f))}>{pending ? "Saving..." : "Save"}</button>
        <button type="button" className="text-sm font-bold underline" disabled={pending} onClick={() => run(() => undoSignInRulesAction())} data-undo-sign-in>Undo the Last Change</button>
        {msg && <span role="status" className={`text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral"}`}>{msg.message}</span>}
      </div>
    </div>
  );
}
