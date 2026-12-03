"use client";

import { useState } from "react";
import { twoStepCodeAction } from "./actions";

/** New plan WF-13-8: the 6-digit code (or a recovery code); after the first setup the recovery codes show once. */
export default function TwoStepForm({ mode, home }: { mode: "verify" | "setup"; home: string }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  if (codes)
    return (
      <div data-recovery-codes>
        <p className="font-bold">Your Recovery Codes</p>
        <p className="mt-1 text-sm text-muted">Write these down and keep them somewhere safe. Each one works once, if your phone is lost. They are shown only now.</p>
        <ul className="mt-3 grid grid-cols-2 gap-1 font-mono text-sm">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
        <a href={home} className="btn mt-4 inline-block">Continue to Admin</a>
      </div>
    );
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const r = await twoStepCodeAction(code).catch(() => ({ ok: false, message: "Something went wrong. Please try again." }) as { ok: boolean; message: string; recoveryCodes?: string[] });
        setBusy(false);
        if (r.ok && r.recoveryCodes) setCodes(r.recoveryCodes);
        else if (r.ok) window.location.href = home;
        else setMessage(r.message);
      }}
      data-two-step-form
    >
      <label className="block">
        <span className="label">{mode === "setup" ? "Code From the App" : "Code From Your Authenticator App"}</span>
        <input value={code} onChange={(e) => setCode(e.target.value)} inputMode={mode === "setup" ? "numeric" : "text"} autoComplete="one-time-code" autoFocus required className="input font-mono text-lg tracking-widest" placeholder="123456" />
      </label>
      {mode === "verify" && <p className="mt-1 text-xs text-muted">Lost your phone? Enter one of your recovery codes instead.</p>}
      {message && <p role="alert" className="mt-2 text-sm font-semibold text-[#b3261e]">{message}</p>}
      <button className="btn mt-4 w-full" disabled={busy}>{busy ? "Checking…" : mode === "setup" ? "Turn On Two-Step Sign-in" : "Sign In"}</button>
    </form>
  );
}
