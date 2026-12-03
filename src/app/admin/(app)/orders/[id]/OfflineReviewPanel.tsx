"use client";

import { useState, useTransition } from "react";
import { markOfflineCheckedAction } from "../actions";

/** Website-First p5 (Dec 3, 2026): the Owner's list of payments recorded by hand that wait for review, with Mark Checked. */
export function OfflineReviewPanel(props: { orderId: number; rows: { id: number; text: string }[] }) {
  const [done, setDone] = useState<number[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const left = props.rows.filter((r) => !done.includes(r.id));
  if (!left.length && !msg) return null;
  return (
    <div className="mt-2 rounded-lg border border-black/10 p-2 text-left" data-offline-review>
      <div className="text-xs font-bold text-navy">Offline Payments Waiting for Review</div>
      <ul className="text-xs">
        {left.map((r) => (
          <li key={r.id} className="mt-1 flex flex-wrap items-center gap-2" data-offline-review-row>
            <span>{r.text}</span>
            <button
              type="button"
              className="btn-ghost py-0.5 text-xs"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await markOfflineCheckedAction(props.orderId, r.id);
                  setMsg(res);
                  if (res.ok) setDone((d) => [...d, r.id]);
                })
              }
            >
              Mark Checked
            </button>
          </li>
        ))}
      </ul>
      {msg && <p className={`mt-1 text-xs ${msg.ok ? "text-[#13895C]" : "text-coral-dark"}`}>{msg.message}</p>}
    </div>
  );
}
