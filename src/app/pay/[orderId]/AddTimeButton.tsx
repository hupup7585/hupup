"use client";

import { useEffect, useState, useTransition } from "react";
import { addTimeAction } from "./actions";

/**
 * The payment link's "add more time" button (Abraham, Nov 30, 2026, 10:34 / 10:38 PM ET): shows when the hold has the
 * Admin's warning minutes or fewer left, adds the Admin's minutes each press, and goes away after the last use. Its
 * words are Hark's proposal, waiting for Abraham (the button is shown only once the Owner turns it on).
 */
/** lastWarning (Q17): shown with the button before the last add; null while its words wait for Abraham's OK. */
export default function AddTimeButton({ orderId, token, until, warnMs, usesLeft, label, serverNow, lastWarning = null }: { orderId: number; token: string; until: string; warnMs: number; usesLeft: number; label: string; serverNow?: string; lastWarning?: string | null }) {
  // Deep check Nov 30 11:58 B22: the server's clock, not the phone's: a phone clock a few minutes fast hid the button
  // while the hold was still running (a slow one showed it late). The difference is taken once, when the page loads.
  const [skew] = useState(() => (serverNow ? new Date(serverNow).getTime() - Date.now() : 0));
  const clock = () => Date.now() + skew;
  const [end, setEnd] = useState(() => new Date(until).getTime());
  const [left, setLeft] = useState(usesLeft);
  const [now, setNow] = useState(clock);
  const [pending, start] = useTransition();
  // one timer at the moment the button should show, and one when the time is up (a clock only: nothing is asked of the
  // server until the customer presses the button)
  useEffect(() => {
    const at = [end - warnMs, end].map((t) => t - clock()).filter((ms) => ms > 0);
    const timers = at.map((ms) => setTimeout(() => setNow(clock()), ms + 50));
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- clock depends only on skew, fixed at load
  }, [end, warnMs]);
  if (left <= 0 || end - now > warnMs || end <= now) return null;
  return (
    <>
    {left === 1 && lastWarning && <p data-add-time-last className="mt-4 text-sm font-semibold">{lastWarning}</p>}
    <button
      type="button"
      data-add-time
      disabled={pending}
      className="btn-dark mt-4 w-full py-3"
      onClick={() =>
        start(async () => {
          const r = await addTimeAction(orderId, token);
          if (r.ok && r.until) {
            setEnd(new Date(r.until).getTime());
            setLeft(r.usesLeft ?? 0);
          } else setLeft(0);
        })
      }
    >
      {label}
    </button>
    </>
  );
}
