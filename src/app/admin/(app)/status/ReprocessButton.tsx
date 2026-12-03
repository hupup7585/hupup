"use client";

import { useState, useTransition } from "react";
import { reprocessSolaNoticeAction, type JobsResult } from "./job-actions";

/** Payments deep check item 23: "Process Again" on a Sola notice that failed (500). Owner only (checked again). */
export default function ReprocessButton({ id }: { id: number }) {
  const [msg, setMsg] = useState<JobsResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className="ml-2 inline-flex flex-wrap items-center gap-2" data-reprocess={id}>
      <button
        type="button"
        className="btn-ghost px-2 py-0.5 text-xs"
        disabled={pending}
        onClick={() =>
          start(async () => {
            if (!confirm("Check this order against Sola's own report now and record an approved sale on it? Nothing is charged.")) return;
            setMsg(await reprocessSolaNoticeAction(id));
          })
        }
      >
        {pending ? "Checking..." : "Process Again"}
      </button>
      {msg && <span className={`text-xs ${msg.ok ? "text-[#13895C]" : "text-[#C83A2F]"}`}>{msg.message}</span>}
    </span>
  );
}
