"use client";

import { useState, useTransition } from "react";
import { recordOldSolaSaleAction, type JobsResult } from "./job-actions";

/** PA-14 (c): the Owner's Record on Order button for one Sola sale from before Nov 29, 7:15 PM (Owner checked again). */
export default function RecordOldSaleButton({ orderId, orderNumber, refNum }: { orderId: number; orderNumber: string; refNum: string }) {
  const [msg, setMsg] = useState<JobsResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className="ml-2 inline-flex flex-wrap items-center gap-2" data-record-old-sale={refNum}>
      {!msg?.ok && (
        <button
          type="button"
          className="btn-ghost px-2 py-0.5 text-xs"
          disabled={pending}
          onClick={() =>
            start(async () => {
              if (!confirm(`Record this Sola sale on Order Number ${orderNumber}? Nothing is charged.`)) return;
              setMsg(await recordOldSolaSaleAction(orderId, refNum));
            })
          }
        >
          {pending ? "Recording..." : `Record on Order ${orderNumber}`}
        </button>
      )}
      {msg && <span className={`text-xs ${msg.ok ? "text-[#13895C]" : "text-[#C83A2F]"}`}>{msg.message}</span>}
    </span>
  );
}
