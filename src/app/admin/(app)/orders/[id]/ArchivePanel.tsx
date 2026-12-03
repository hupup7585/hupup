"use client";

import { useState, useTransition } from "react";
import { archiveOrderAction, unarchiveOrderAction } from "./archive-actions";

type ArchiveResult = { ok: boolean; message: string };

/**
 * New plan CR-4: Owner only. Archive a finished order (hidden from All Orders, everything kept) while orderArchiveOn is
 * on; Unarchive whenever the order is archived (also with the switch off).
 */
export default function ArchivePanel(props: { orderId: number; archived: { at: string; by: string } | null; canArchive: boolean }) {
  const [msg, setMsg] = useState<ArchiveResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="card p-5" data-archive-panel>
      <h2 className="font-bold">Archive</h2>
      {props.archived ? (
        <>
          <p className="mb-2 text-sm" data-archived-now>Archived on {props.archived.at} by {props.archived.by}. It is hidden from All Orders; everything on it is kept.</p>
          <button type="button" className="btn-ghost" disabled={pending} onClick={() => start(async () => setMsg(await unarchiveOrderAction(props.orderId)))}>{pending ? "Saving..." : "Unarchive"}</button>
        </>
      ) : props.canArchive ? (
        <>
          <p className="mb-2 text-xs text-muted">Hide this finished order from All Orders. Nothing is deleted: its items, payments, texts and history are all kept, and Unarchive brings it back.</p>
          <button type="button" className="btn-ghost" disabled={pending} onClick={() => start(async () => setMsg(await archiveOrderAction(props.orderId)))}>{pending ? "Saving..." : "Archive"}</button>
        </>
      ) : (
        <p className="text-sm text-muted">Only a cancelled, picked up or ended hold order can be archived.</p>
      )}
      {msg && <p role="status" className={`mt-2 text-sm ${msg.ok ? "text-[#1f6f3a]" : "text-[#b3261e]"}`}>{msg.message}</p>}
    </div>
  );
}
