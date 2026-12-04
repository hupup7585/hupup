"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { approveClipTextAction, deleteStudioFileAction, restoreVersionAction, versionHistoryAction } from "./actions";

type F = { id: number; name: string; source: string; note: string | null; seconds: number | null; voice: string | null; text: string | null; textStatus: string | null; slots: string[]; liveSlots: string[]; createdAt: string };
type V = { id: number; name: string; note: string | null; createdAt: string; deleted: boolean; seconds: number | null };
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });

/** One studio file: play, download, open in the editor, its versions (with Restore), and Delete (asks twice; refused while live). */
export function FileRow({ f }: { f: F }) {
  const router = useRouter();
  const [msg, setMsg] = useState("");
  const [versions, setVersions] = useState<V[] | null>(null);
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<void>) => start(async () => { setMsg(""); await fn(); });

  const del = () =>
    act(async () => {
      // the server asks twice; each question is shown here before going on
      for (let yes = 0; ; yes++) {
        const r = await deleteStudioFileAction(f.id, yes);
        if (!r.ok) return setMsg(r.message);
        if ("deleted" in r) return router.refresh();
        if (!("ask" in r) || !window.confirm(r.ask as string)) return;
      }
    });
  const showVersions = () => act(async () => {
    const r = await versionHistoryAction(f.id);
    if (r.ok) setVersions(r.versions);
    else setMsg(r.message);
  });
  const restore = (id: number) => act(async () => {
    const r = await restoreVersionAction(id);
    setMsg(r.ok ? "Restored as a new file. Nothing was overwritten." : r.message);
    if (r.ok) router.refresh();
  });
  const approve = () => act(async () => {
    if (!window.confirm(`Confirm these exact words?\n\n${f.text}`)) return;
    const r = await approveClipTextAction(f.id);
    if (r.ok) router.refresh();
    else setMsg(r.message);
  });

  return (
    <li className="card p-3" data-studio-file={f.id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-semibold">{f.name}</div>
          <div className="text-sm text-muted">
            {when(f.createdAt)}{f.seconds != null ? ` · ${f.seconds} s` : ""}{f.voice ? ` · ${f.voice.replace(/^Google\.en-US-Chirp3-HD-/, "")}` : ""}{f.note ? ` · ${f.note}` : ""}
          </div>
          {f.slots.length > 0 && <div className="text-sm">In slots: {f.slots.join(", ")}{f.liveSlots.length ? ` (live: ${f.liveSlots.join(", ")})` : ""}</div>}
          {f.text && (
            <div className="mt-1 text-sm">
              Words: &ldquo;{f.text}&rdquo; <span className="font-semibold">{f.textStatus === "approved" ? "Confirmed" : "Draft"}</span>
            </div>
          )}
        </div>
        <audio controls preload="none" src={`/api/admin/studio/file/${f.id}`} className="w-56" aria-label={`Play ${f.name}`} />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Link className="btn-ghost min-h-11" href={{ pathname: "/admin/phone/studio", query: { file: String(f.id) } }}>Open in Studio</Link>
        <a className="btn-ghost min-h-11" href={`/api/admin/studio/file/${f.id}?download=1`}>Download</a>
        <button type="button" className="btn-ghost min-h-11" onClick={showVersions} disabled={pending}>Version History</button>
        {f.text && f.textStatus !== "approved" && <button type="button" className="btn-ghost min-h-11" onClick={approve} disabled={pending}>Confirm Words</button>}
        <button type="button" className="btn-ghost min-h-11" onClick={del} disabled={pending || f.liveSlots.length > 0} title={f.liveSlots.length ? "A live line plays this file" : undefined}>Delete</button>
      </div>
      {msg && <p className="mt-2 text-sm font-semibold" role="status">{msg}</p>}
      {versions && (
        <ol className="mt-2 grid gap-1 text-sm" aria-label="Versions">
          {versions.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center gap-2">
              <span>{when(v.createdAt)}: {v.note ?? "First version"}{v.id === f.id ? " (this one)" : ""}{v.deleted ? " (deleted)" : ""}</span>
              {v.id !== f.id && <button type="button" className="btn-ghost min-h-11" onClick={() => restore(v.id)} disabled={pending}>Restore</button>}
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}
