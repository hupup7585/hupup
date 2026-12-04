"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { usPhone } from "@/lib/phone";
import { DIAL_KEYS, NO_DEVICE, barStep, callBlocked, callClock, pressKey, type SoftphoneCall, type SoftphoneDevice } from "@/lib/softphone-bar";

/**
 * A30: the phone bar (shown only with Settings "Phone Bar in Admin" on, to the people Click-to-Call: Who May Call
 * allows). Check Setup asks the site for a token (free) to prove the switch, the access and the Twilio values. Calling
 * itself waits for the open question (the free @twilio/voice-sdk package); see src/lib/softphone-bar.ts.
 */
export default function PhoneBar() {
  const [st, send] = useReducer(barStep, { s: "idle" });
  const [typed, setTyped] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const token = useRef<string | null>(null);
  const device = useRef<SoftphoneDevice | null>(null);
  const call = useRef<SoftphoneCall | null>(null);

  useEffect(() => {
    // the on-screen call clock only (no request to the site); one tick at a time, only during a call
    if (st.s !== "in_call") return;
    const t = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(t);
  }, [st.s, now]);
  useEffect(() => () => device.current?.destroy(), []);

  async function check() {
    send({ t: "check" });
    try {
      const r = await fetch("/api/admin/softphone-token", { method: "POST" });
      const j = (await r.json()) as { token?: string; error?: string };
      if (!r.ok || !j.token) return send({ t: "token_bad", note: j.error ?? "The phone bar is not ready." });
      token.current = j.token;
      send({ t: "token_ok" });
    } catch {
      send({ t: "token_bad", note: "Could not reach the site. Try again." });
    }
  }

  async function dial() {
    const to = usPhone(typed);
    if (!to || !NO_DEVICE || !token.current) return;
    send({ t: "dial", to });
    try {
      device.current ??= await NO_DEVICE(token.current);
      const c = await device.current.connect(to);
      call.current = c;
      c.onEnd(() => send({ t: "ended" }));
      send({ t: "answered", at: Date.now() });
    } catch {
      send({ t: "failed", note: "The call did not go through." });
    }
  }

  const blocked = callBlocked(st, typed, NO_DEVICE);
  const live = st.s === "in_call" || st.s === "calling";
  return (
    <section className="card mb-4 grid gap-3 p-4 text-sm" data-phone-bar>
      <h2 className="text-lg font-black">Phone Bar</h2>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-secondary" onClick={check} disabled={st.s === "checking" || live}>{st.s === "checking" ? "Checking…" : "Check Setup"}</button>
        <span role="status" className={st.s === "error" ? "text-red-700" : "text-muted"}>
          {st.s === "ready" ? "Setup is complete." : st.s === "error" ? st.note : st.s === "in_call" ? `On the call ${callClock(now - st.since)}${st.muted ? " (muted)" : ""}` : st.s === "calling" ? "Calling…" : ""}
        </span>
      </div>
      <label className="grid gap-1">
        <span className="label">Number to Call</span>
        <input type="tel" className="input" value={typed} onChange={(e) => setTyped(e.target.value.slice(0, 20))} disabled={live} />
      </label>
      <div className="grid max-w-xs grid-cols-3 gap-2" aria-label="Dial Pad">
        {DIAL_KEYS.map((k) => (
          <button key={k} type="button" className="btn-secondary" onClick={() => (st.s === "in_call" ? call.current?.sendDigits(k) : setTyped((v) => pressKey(v, k)))}>{k}</button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {live ? (
          <>
            <button type="button" className="btn-secondary" onClick={() => { call.current?.mute(!(st.s === "in_call" && st.muted)); send({ t: "mute" }); }} disabled={st.s !== "in_call"}>{st.s === "in_call" && st.muted ? "Unmute" : "Mute"}</button>
            <button type="button" className="btn-primary" onClick={() => { call.current?.disconnect(); send({ t: "ended" }); }}>Hang Up</button>
          </>
        ) : (
          <>
            <button type="button" className="btn-primary" onClick={dial} disabled={blocked !== null}>Call</button>
            <button type="button" className="btn-secondary" onClick={() => setTyped("")}>Clear</button>
          </>
        )}
      </div>
      {blocked && !live ? <p className="text-xs text-muted">{blocked}</p> : null}
      <p className="text-xs text-muted">The customer sees the business&rsquo;s callback number, never yours. Each minute costs money.</p>
    </section>
  );
}
