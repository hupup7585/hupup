"use client";

import { useState, useTransition } from "react";
import { logoutAction, secondStepAction } from "./actions";

/** O4: the second step at sign-in, shown only to someone who set up an authenticator app (setting signInSecondStep). */
export default function SecondStepForm() {
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ready = recovery ? code.replace(/[^a-z2-7]/gi, "").length === 8 : code.length === 6;
  return (
    <div data-second-step className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-black/5">
      <div className="bg-sky px-8 pb-6 pt-8 text-center">
        <h1 className="text-lg font-extrabold text-navy">Code From Your App</h1>
      </div>
      <div className="h-1.5 bg-sun" aria-hidden />
      <form
        className="space-y-4 px-8 py-8"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          start(async () => {
            const r = await secondStepAction(code);
            if (r && !r.ok) setError(r.error ?? "Sign in again.");
          });
        }}
      >
        <p className="text-sm text-muted">{recovery ? "Type one of your recovery codes. Each one works once." : "Open your authenticator app and type the 6-digit code it shows for Hup Up Attractions."}</p>
        <label className="block">
          <span className="label">{recovery ? "Recovery Code" : "6-Digit Code"}</span>
          {recovery ? (
            <input autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} className="input text-center text-xl" placeholder="abcd-efgh" value={code} onChange={(e) => setCode(e.target.value)} data-recovery-input />
          ) : (
            <input autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="input text-center text-2xl tracking-[0.4em]" placeholder="••••••" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} data-app-code-input />
          )}
        </label>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        <button className="btn-dark w-full py-3" disabled={pending || !ready}>
          {pending ? "Checking…" : "Sign In"}
        </button>
        <div className="flex justify-between text-sm">
          <button type="button" className="text-navy underline" onClick={() => (setRecovery(!recovery), setCode(""), setError(null))} data-use-recovery>
            {recovery ? "Use the App Code" : "Use a Recovery Code"}
          </button>
          <button type="button" className="text-muted underline" onClick={() => start(async () => logoutAction())}>
            Start Over
          </button>
        </div>
      </form>
    </div>
  );
}
