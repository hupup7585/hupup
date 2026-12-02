"use client";

import { useState, useTransition } from "react";
import { approveDraftWordsAction, saveDraftWordsAction, undoDraftWordsAction, type DraftWordsResult } from "./draft-words-actions";

/** Draft words that wait for Abraham's OK (rule R3). Owner only. Customers never see a draft. */
export default function DraftWordsForm({ id, title, help, draft, approved, waiting }: { id: string; title: string; help: string; draft: string; approved: string; waiting: boolean }) {
  const [text, setText] = useState(draft);
  const [msg, setMsg] = useState<DraftWordsResult | null>(null);
  const [pending, start] = useTransition();
  const run = (f: () => Promise<DraftWordsResult>) =>
    start(async () => {
      const r = await f();
      setMsg(r);
      if (r.ok && r.message !== "No changes.") location.reload();
    });
  return (
    <section className="card mt-6 space-y-3 p-4" data-draft-words={id}>
      <h2 className="text-lg font-black">{title}</h2>
      <p className="text-sm text-muted">{help}</p>
      <p className="text-sm">
        {waiting ? (
          <span className="rounded-full bg-[#FFF4D6] px-2 py-0.5 text-xs font-bold text-[#8A5A00]" data-draft-waiting>Draft, Waiting for Abraham&rsquo;s OK</span>
        ) : approved ? (
          <span className="rounded-full bg-mint/15 px-2 py-0.5 text-xs font-bold text-[#13895C]">Approved</span>
        ) : (
          <span className="text-muted">No words yet.</span>
        )}
      </p>
      {approved && <p className="rounded-lg bg-bg p-2 text-sm" data-approved-words>Approved: {approved}</p>}
      <label className="block">
        <span className="label">Draft</span>
        <textarea className="input" rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-ghost" disabled={pending} onClick={() => run(() => saveDraftWordsAction(id, text))}>Save Draft</button>
        <button type="button" className="btn-dark" disabled={pending || !waiting} onClick={() => run(() => approveDraftWordsAction(id))} data-approve-words>Approve (Abraham)</button>
        <button type="button" className="text-sm font-bold underline" disabled={pending} onClick={() => run(() => undoDraftWordsAction(id))}>Undo the Last Change</button>
        {msg && <span role="status" className={`text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral"}`}>{msg.message}</span>}
      </div>
      <p className="text-xs text-muted">Customers never see a draft. The approved words are used once this part is connected.</p>
    </section>
  );
}
