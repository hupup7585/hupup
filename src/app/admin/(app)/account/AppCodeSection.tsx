"use client";

import { useState, useTransition } from "react";
import { beginAppSetupAction, confirmAppSetupAction, turnOffAppAction } from "./actions";

/** O4: set up (or turn off) the authenticator app for the second sign-in step. Shown only when the Owner's setting asks for it or it is already on. */
export default function AppCodeSection({ on, since, recoveryLeft, required }: { on: boolean; since: string | null; recoveryLeft: number; required: boolean }) {
  const [setup, setSetup] = useState<{ secret: string; link: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [isOn, setIsOn] = useState(on);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <section className="card mt-5 p-5" id="app-code" data-app-code>
      <h2 className="mb-1 text-lg font-bold">Authenticator App</h2>
      {codes ? (
        <div data-recovery-codes>
          <p className="mb-2 text-sm">It is on. Keep these 10 recovery codes somewhere safe (not on the same phone). Each one works once if you lose your phone. They are shown only now.</p>
          <ul className="mb-3 grid grid-cols-2 gap-1 font-mono text-sm">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
          <button type="button" className="btn-dark" onClick={() => setCodes(null)}>I Saved Them</button>
        </div>
      ) : isOn ? (
        <div>
          <p className="mb-3 text-sm text-muted">On{since ? ` since ${since}` : ""}. At sign-in you also type the code from your app. Recovery codes left: {recoveryLeft}.</p>
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => (e.preventDefault(), start(async () => { const r = await turnOffAppAction(code); if (r.ok) (setIsOn(false), setCode(""), setMsg("Turned off.")); else setMsg(r.error ?? null); }))}>
            <input className="input w-40" inputMode="numeric" placeholder="Code from app" aria-label="Code from your app" value={code} onChange={(e) => setCode(e.target.value)} />
            <button className="btn-ghost" disabled={pending || code.length < 6}>Turn Off</button>
          </form>
        </div>
      ) : setup ? (
        <div className="space-y-3 text-sm" data-app-setup>
          <p>1. In your authenticator app, add an account by typing this key (or open the link on your phone):</p>
          <p className="break-all rounded-lg bg-sky/40 p-2 font-mono text-base" data-app-secret>{setup.secret.match(/.{1,4}/g)?.join(" ")}</p>
          <p><a className="text-navy underline" href={setup.link}>Open in My Authenticator App</a></p>
          <p>2. Type the 6-digit code the app shows:</p>
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => (e.preventDefault(), start(async () => { const r = await confirmAppSetupAction(code); if (r.ok && r.recoveryCodes) (setCodes(r.recoveryCodes), setIsOn(true), setSetup(null), setCode(""), setMsg(null)); else setMsg(r.error ?? null); }))}>
            <input className="input w-40 text-center tracking-[0.3em]" inputMode="numeric" maxLength={6} placeholder="••••••" aria-label="6-digit code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
            <button className="btn-dark" disabled={pending || code.length !== 6}>Turn On</button>
          </form>
        </div>
      ) : (
        <div>
          <p className="mb-3 text-sm text-muted">
            {required ? "The Owner asks for a second step at sign-in. Until you set it up you sign in as before. " : ""}
            A free app on your phone (Google Authenticator, Microsoft Authenticator and others) shows a new 6-digit code every 30 seconds.
          </p>
          <button type="button" className="btn-dark" disabled={pending} onClick={() => start(async () => { const r = await beginAppSetupAction(); if (r.ok && r.secret && r.link) setSetup({ secret: r.secret, link: r.link }); else setMsg(r.error ?? null); })}>
            Set Up an Authenticator App
          </button>
        </div>
      )}
      {msg && <p role="status" className="mt-2 text-sm font-semibold text-navy">{msg}</p>}
    </section>
  );
}
