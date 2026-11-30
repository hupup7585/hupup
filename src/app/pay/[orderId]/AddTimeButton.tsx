"use client";

import { useEffect, useState, useTransition } from "react";
import { addTimeAction } from "./actions";

/**
 * The payment link's "add more time" button (Abraham, Nov 30, 2026, 10:34 / 10:38 PM ET): shows when the hold has the
 * Admin's warning minutes or fewer left, adds the Admin's minutes each press, and goes away after the last use. Its
 * words are Hark's proposal, waiting for Abraham (the button is shown only once the Owner turns it on).
 */
export default function AddTimeButton({ orderId, token, until, warnMs, usesLeft, label }: { orderId: number; token: string; until: string; warnMs: number; usesLeft: number; label: string }) {
  const [end, setEnd] = useState(() => new Date(until).getTime());
  const [left, setLeft] = useState(usesLeft);
  const [now, setNow] = useState(() => Date.now());
  const [pending, start] = useTransition();
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (left <= 0 || end - now > warnMs || end <= now) return null;
  return (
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
  );
}
