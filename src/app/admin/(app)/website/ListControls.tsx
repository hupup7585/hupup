"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { saveDraftAction } from "../config/actions";

/**
 * Website plan rule R1 (Abraham, Dec 2, 2026: every list gets Add, Edit, Remove, Reorder and On/Off): buttons for the
 * home page sections and the menu links. Saving makes a draft in All settings (the same setting, the same checks);
 * the Owner publishes it there (customer words with "I approve these exact words"), with its history and Undo.
 */
function DraftForm({ settingKey, value, children, disabled }: { settingKey: string; value: string; children?: React.ReactNode; disabled?: boolean }) {
  return (
    <form action={saveDraftAction} className="mt-3 flex flex-wrap items-center gap-2">
      <input type="hidden" name="key" value={settingKey} />
      <input type="hidden" name="type" value="list" />
      <input type="hidden" name="value" value={value} />
      <input type="hidden" name="reason" value="Changed with the buttons on the Website page" />
      {children}
      <button className="btn-dark" disabled={disabled}>
        Save as a Draft
      </button>
      <span className="text-xs text-muted">Then publish it in All settings.</span>
    </form>
  );
}

const move = <T,>(list: T[], i: number, by: number): T[] => {
  const j = i + by;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
};

/** The home page sections: move up and down, on and off. The top stays first and on; Stay Informed stays last. */
export function SectionsControl({ initial }: { initial: { key: string; name: string; on: boolean }[] }) {
  const [rows, setRows] = useState(initial);
  const value = rows.map((r) => `${r.key}${r.on ? "" : " off"}`).join("\n");
  const locked = (k: string) => k === "top" || k === "stay";
  return (
    <div data-sections-control>
      <ul className="divide-y divide-line">
        {rows.map((r, i) => (
          <li key={r.key} className="flex items-center gap-2 py-2 text-sm">
            <span className="flex-1 font-semibold">{r.name}</span>
            <button type="button" className="btn-ghost" aria-label={`Move ${r.name} up`} disabled={locked(r.key) || i <= 1} onClick={() => setRows(move(rows, i, -1))}>
              <ArrowUp className="h-4 w-4" aria-hidden />
            </button>
            <button type="button" className="btn-ghost" aria-label={`Move ${r.name} down`} disabled={locked(r.key) || i >= rows.length - 2} onClick={() => setRows(move(rows, i, 1))}>
              <ArrowDown className="h-4 w-4" aria-hidden />
            </button>
            <label className="flex items-center gap-1">
              <input type="checkbox" aria-label={`Show ${r.name}`} checked={r.on} disabled={r.key === "top"} onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, on: e.target.checked } : x)))} /> On
            </label>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-muted">The top of the page stays first and on (it holds the page&rsquo;s main heading and Call to Book); Stay Informed stays last. A menu link to a hidden section is left out of the menu while it is hidden.</p>
      <DraftForm settingKey="siteHomeSections" value={value} />
    </div>
  );
}

/** The menu links: add, edit, remove, move up and down. */
export function MenuLinksControl({ initial }: { initial: [string, string][] }) {
  const [rows, setRows] = useState(initial.map(([name, href]) => ({ name, href })));
  const value = rows.map((r) => `${r.name.trim()} | ${r.href.trim()}`).join("\n");
  const set = (i: number, part: "name" | "href", v: string) => setRows(rows.map((x, k) => (k === i ? { ...x, [part]: v } : x)));
  return (
    <div data-menu-links-control>
      <ul className="space-y-2">
        {rows.map((r, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2 text-sm">
            <input className="input w-40" value={r.name} maxLength={24} onChange={(e) => set(i, "name", e.target.value)} aria-label="Link name" />
            <input className="input flex-1" value={r.href} onChange={(e) => set(i, "href", e.target.value)} aria-label="Link address" />
            <button type="button" className="btn-ghost" aria-label={`Move ${r.name} up`} disabled={i === 0} onClick={() => setRows(move(rows, i, -1))}>
              <ArrowUp className="h-4 w-4" aria-hidden />
            </button>
            <button type="button" className="btn-ghost" aria-label={`Move ${r.name} down`} disabled={i === rows.length - 1} onClick={() => setRows(move(rows, i, 1))}>
              <ArrowDown className="h-4 w-4" aria-hidden />
            </button>
            <button type="button" className="btn-ghost" aria-label={`Remove ${r.name}`} disabled={rows.length <= 1} onClick={() => setRows(rows.filter((_, k) => k !== i))}>
              <Trash2 className="h-4 w-4" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="btn-ghost mt-2" disabled={rows.length >= 8} onClick={() => setRows([...rows, { name: "", href: "/" }])}>
        <Plus className="h-4 w-4" aria-hidden /> Add a Link
      </button>
      <p className="mt-1 text-xs text-muted">Addresses: a page or section of this website (starting with /, for example /#hours) or a secure link (https://). Up to 8. The footer&rsquo;s Privacy Policy, text message terms and Text Updates links always stay.</p>
      <DraftForm settingKey="siteNavLinks" value={value} disabled={rows.some((r) => !r.name.trim() || !r.href.trim())} />
    </div>
  );
}
