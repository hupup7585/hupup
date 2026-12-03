"use client";

import { useState, useTransition } from "react";
import { saveBooksNumbersAction, undoBooksNumbersAction, type BooksNumbers, type BooksNumbersResult } from "./books-numbers-actions";

/** Item 72 (new plan, Abraham, Dec 2, 2026): aging buckets, bank match days and the 1099 amount. Owner only. */
export default function BooksNumbersForm({ initial, law1099, periodLocked = false }: { initial: BooksNumbers; law1099: string; periodLocked?: boolean }) {
  const [f, setF] = useState<BooksNumbers>(initial);
  const [msg, setMsg] = useState<BooksNumbersResult | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<BooksNumbersResult>) =>
    start(async () => {
      const r = await fn();
      setMsg(r);
      if (r.ok && r.message !== "No changes.") location.reload();
    });
  return (
    <div className="space-y-3" data-books-numbers>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">Aging Days</span>
          <input className="input" value={f.agingDays} onChange={(e) => setF({ ...f, agingDays: e.target.value })} />
          <span className="mt-1 block text-xs text-muted">Where each &ldquo;days late&rdquo; group ends. Today 30, 60, 90 (1-30, 31-60, 61-90, 90+). Blank goes back to that.</span>
        </label>
        <label className="block">
          <span className="label">Bank Match Days</span>
          <input className="input" inputMode="numeric" value={f.matchDays} onChange={(e) => setF({ ...f, matchDays: e.target.value })} />
          <span className="mt-1 block text-xs text-muted">A bank line matches an entry of the same amount up to this many days apart. Today 5.</span>
        </label>
        <label className="block">
          <span className="label">1099 Amount ($)</span>
          <input className="input" value={f.amount1099} placeholder={law1099} onChange={(e) => setF({ ...f, amount1099: e.target.value })} />
          <span className="mt-1 block text-xs text-muted">Empty: the law&rsquo;s amount (${law1099} this year).</span>
        </label>
        <label className="flex items-center gap-2 self-center text-sm">
          <input type="checkbox" checked={f.accountantOk} onChange={(e) => setF({ ...f, accountantOk: e.target.checked })} /> The Accountant Said OK
        </label>
        <label className="block">
          <span className="label">Sales Tax Filing</span>
          <select className="input" disabled={periodLocked} value={f.salesTaxFrequency ?? "quarterly"} onChange={(e) => setF({ ...f, salesTaxFrequency: e.target.value as "quarterly" | "annual" | "monthly" })} data-sales-tax-frequency>
            <option value="quarterly">Every Quarter (Dec-Feb, Mar-May, Jun-Aug, Sep-Nov)</option>
            <option value="annual">Once a Year (Mar-Feb)</option>
            <option value="monthly">Every Month (Part-Quarterly)</option>
          </select>
          <span className="mt-1 block text-xs text-muted">Today every quarter. Once a year only if New York State told you to file once a year. Every month (part-quarterly) only if New York State told you to (a business with more than $300,000 of taxable sales in a quarter). Due the 20th after the period.</span>
        </label>
        <label className="flex items-center gap-2 self-center text-sm">
          <input type="checkbox" checked={Boolean(f.taxAccountantOk)} onChange={(e) => setF({ ...f, taxAccountantOk: e.target.checked })} /> The Accountant Said OK to the Sales Tax Filing
        </label>
        <label className="block sm:col-span-2">
          <span className="label">Towns for Sales Tax</span>
          <textarea className="input min-h-20" value={f.countyTowns ?? ""} placeholder="Rockland: Hillcrest, Pomona" onChange={(e) => setF({ ...f, countyTowns: e.target.value })} data-county-towns />
          <span className="mt-1 block text-xs text-muted">Towns to add to the sales tax county list, one county per line. A delivery town not on the list shows as &ldquo;Orange (check)&rdquo;. Empty: the built-in list only.</span>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-dark" disabled={pending} onClick={() => run(() => saveBooksNumbersAction(f))}>{pending ? "Saving..." : "Save"}</button>
        <button type="button" className="text-sm font-bold underline" disabled={pending} onClick={() => run(() => undoBooksNumbersAction())} data-undo-books-numbers>Undo the Last Change</button>
        {msg && <span role="status" className={`text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral"}`}>{msg.message}</span>}
      </div>
    </div>
  );
}
