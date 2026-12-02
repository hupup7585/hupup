"use client";

import { useState, useTransition } from "react";
import { saveTypeListAction, undoItemTypesAction, type TypesResult } from "./actions";
import type { TypeDef } from "@/lib/item-types";

/**
 * Item 40 (new plan, Abraham, Dec 2, 2026): the Item types list with Add, Edit, Turn Off, Move Up / Down and one Save,
 * plus Undo the Last Change. Built-in types can be renamed and changed but not removed; a new type can be removed.
 */
export default function TypeListEditor({ initial, kinds, clips }: { initial: TypeDef[]; kinds: { value: string; label: string }[]; clips: { value: string; label: string }[] }) {
  const [list, setList] = useState<TypeDef[]>(initial);
  const [addName, setAddName] = useState("");
  const [msg, setMsg] = useState<TypesResult | null>(null);
  const [pending, start] = useTransition();
  const builtin = (id: string) => kinds.some((k) => k.value === id);
  const set = (i: number, patch: Partial<TypeDef>) => setList((l) => l.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const move = (i: number, d: -1 | 1) =>
    setList((l) => {
      const j = i + d;
      if (j < 0 || j >= l.length) return l;
      const n = [...l];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  const run = (f: () => Promise<TypesResult>, after?: () => void) =>
    start(async () => {
      const r = await f();
      setMsg(r);
      if (r.ok) {
        after?.();
        location.reload();
      }
    });
  return (
    <div className="space-y-3" data-type-list>
      {list.map((t, i) => (
        <div key={t.id} className={`card p-4 ${t.on ? "" : "opacity-70"}`} data-type-def={t.id}>
          <div className="flex flex-wrap items-center gap-2">
            <b className="text-base">{t.name}</b>
            {!t.on && <span className="rounded-full bg-line px-2 py-0.5 text-xs">Off</span>}
            {t.worksLike === "new" && <span className="rounded-full bg-[#FFF4D6] px-2 py-0.5 text-xs font-bold text-[#8A5A00]" data-needs-connect>Needs Claude to Connect</span>}
            <span className="ml-auto flex gap-1">
              <button type="button" className="btn-ghost px-2 py-1 text-sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${t.name} up`}>Move Up</button>
              <button type="button" className="btn-ghost px-2 py-1 text-sm" disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${t.name} down`}>Move Down</button>
            </span>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block">
              <span className="label">Name</span>
              <input className="input" value={t.name} maxLength={60} onChange={(e) => set(i, { name: e.target.value })} />
            </label>
            <label className="block">
              <span className="label">Works Like</span>
              <select className="input" value={t.worksLike} disabled={builtin(t.id)} onChange={(e) => set(i, { worksLike: e.target.value as TypeDef["worksLike"] })}>
                {kinds.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                <option value="new">A New Way (Needs Claude to Connect)</option>
              </select>
              <span className="mt-1 block text-xs text-muted">How the phone, New booking, stock and prices treat it. A new way works like Other until Claude connects it.</span>
            </label>
            <label className="block">
              <span className="label">Box 56 Clip</span>
              <select className="input" value={t.clip} onChange={(e) => set(i, { clip: e.target.value as TypeDef["clip"] })}>
                <option value="">None</option>
                {clips.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
              <span className="mt-1 block text-xs text-muted">Which recorded &ldquo;for the &hellip;&rdquo; clip the order total uses.</span>
            </label>
            <label className="block">
              <span className="label">Spoken Name (One)</span>
              <input className="input" value={t.spokenOne} maxLength={60} onChange={(e) => set(i, { spokenOne: e.target.value })} />
            </label>
            <label className="block">
              <span className="label">Spoken Name (More Than One)</span>
              <input className="input" value={t.spokenMany} maxLength={60} onChange={(e) => set(i, { spokenMany: e.target.value })} />
              <span className="mt-1 block text-xs text-muted">Spoken words need Abraham&rsquo;s yes before they play or are recorded.</span>
            </label>
            <fieldset className="block">
              <span className="label">Add-Ons Offered with It</span>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {list.filter((o) => o.id !== t.id).map((o) => (
                  <span key={o.id} className="flex items-center gap-2 text-sm">
                    <label className="flex items-center gap-1">
                      <input type="checkbox" checked={t.addOns.includes(o.id)} onChange={(e) => set(i, { addOns: e.target.checked ? [...t.addOns, o.id] : t.addOns.filter((a) => a !== o.id), required: (t.required ?? []).filter((a) => e.target.checked || a !== o.id) })} />
                      {o.name}
                    </label>
                    {t.addOns.includes(o.id) && (
                      <label className="flex items-center gap-1 text-xs text-muted" data-addon-required>
                        <input type="checkbox" checked={(t.required ?? []).includes(o.id)} onChange={(e) => set(i, { required: e.target.checked ? [...(t.required ?? []), o.id] : (t.required ?? []).filter((a) => a !== o.id) })} /> Required
                      </label>
                    )}
                  </span>
                ))}
              </div>
              <span className="mt-1 block text-xs text-muted">Required: New Booking reminds staff when the add-on is missing. The website and the phone do not check it yet (Needs Claude to Connect).</span>
            </fieldset>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={t.offers} onChange={(e) => set(i, { offers: e.target.checked })} /> Offers Cover It
            </label>
            {t.id !== "other" && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={t.on} onChange={(e) => set(i, { on: e.target.checked })} /> On
              </label>
            )}
            {!builtin(t.id) && (
              <button type="button" className="text-sm font-semibold text-coral underline" onClick={() => confirm(`Remove the type "${t.name}"? Categories that use it go back to what their name gives.`) && setList((l) => l.filter((x) => x.id !== t.id))}>
                Remove
              </button>
            )}
          </div>
        </div>
      ))}
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="label">New Type Name</span>
          <input className="input" value={addName} maxLength={60} onChange={(e) => setAddName(e.target.value)} placeholder="For example Water slides" />
        </label>
        <button type="button" className="btn-ghost" disabled={pending || !addName.trim()} onClick={() => run(() => saveTypeListAction(list, addName), () => setAddName(""))}>Add Type</button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-dark" disabled={pending} onClick={() => run(() => saveTypeListAction(list))} data-save-type-list>{pending ? "Saving..." : "Save the List"}</button>
        <button type="button" className="text-sm font-bold underline" disabled={pending} onClick={() => run(() => undoItemTypesAction())} data-undo-item-types>Undo the Last Change</button>
        {msg && <span role="status" className={`text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral"}`}>{msg.message}</span>}
      </div>
    </div>
  );
}
