"use client";

import { useState, useTransition } from "react";
import { confirmDataImportAction, dryRunDataImportAction, type DataImportResult } from "./actions";

const VERDICT: Record<string, string> = { add: "Would Add", added: "Added", skip: "Skipped", bad: "Bad Line" };
const TONE: Record<string, string> = { add: "text-[#13895C]", added: "text-[#13895C]", skip: "text-muted", bad: "text-[#8A5A00]" };

/** Main proof 4, A836: paste customers or items, check (dry run), then add the lines marked Would Add. */
export default function DataImportForm() {
  const [kind, setKind] = useState<"customers" | "items">("customers");
  const [text, setText] = useState("");
  const [checked, setChecked] = useState<string | null>(null);
  const [result, setResult] = useState<DataImportResult | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const canAdd = !done && checked === `${kind}\n${text}` && result?.ok === true && result.lines.some((l) => l.verdict === "add");
  const check = () =>
    start(async () => {
      setResult(await dryRunDataImportAction(kind, text));
      setChecked(`${kind}\n${text}`);
      setDone(false);
    });
  const add = () => {
    if (!confirm(kind === "items" ? "Add every line marked Would Add? New items are saved turned off." : "Add every line marked Would Add? Nothing is sent to the customers.")) return;
    start(async () => {
      setResult(await confirmDataImportAction(kind, text));
      setDone(true);
    });
  };
  return (
    <div className="card space-y-4 p-5" data-data-import>
      <label className="block">
        <span className="label">What You Are Importing</span>
        <select className="input" value={kind} onChange={(e) => { setKind(e.target.value === "items" ? "items" : "customers"); setDone(false); }} data-import-kind>
          <option value="customers">Customers (Name | Phone | Email | Address)</option>
          <option value="items">Items (Category | Item Name | Price | Units Owned)</option>
        </select>
      </label>
      <label className="block">
        <span className="label">Lines to Import (One per Line)</span>
        <textarea className="input min-h-48 font-mono text-sm" value={text} onChange={(e) => { setText(e.target.value); setDone(false); }} data-import-lines />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-ghost" disabled={pending || !text.trim()} onClick={check} data-import-dry-run>
          {pending ? "Checking..." : "Check Lines (Nothing Is Saved)"}
        </button>
        <button type="button" className="btn-dark" disabled={pending || !canAdd} onClick={add} data-import-confirm>
          Add the Lines Marked Would Add
        </button>
      </div>
      {result && !result.ok && <p role="status" className="text-sm font-semibold text-coral">{result.message}</p>}
      {result?.ok && (
        <div className="overflow-x-auto" role="status">
          <p className="mb-2 text-sm font-semibold">
            {done ? "Done. " : "Dry run, nothing saved. "}
            {(["add", "added", "skip", "bad"] as const).map((v) => ({ v, n: result.lines.filter((l) => l.verdict === v).length })).filter((x) => x.n).map((x) => `${VERDICT[x.v]}: ${x.n}`).join(", ")}
          </p>
          <table className="w-full text-left text-sm" data-import-results>
            <thead>
              <tr>
                <th className="py-1 pr-3">Line</th>
                <th className="py-1 pr-3">Result</th>
                <th className="py-1 pr-3">Why</th>
                <th className="py-1">Line as Pasted</th>
              </tr>
            </thead>
            <tbody>
              {result.lines.map((l) => (
                <tr key={l.n} className="border-t align-top" data-verdict={l.verdict}>
                  <td className="py-1 pr-3">{l.n}</td>
                  <td className={`py-1 pr-3 font-bold ${TONE[l.verdict]}`}>{VERDICT[l.verdict]}</td>
                  <td className="py-1 pr-3">{l.why}</td>
                  <td className="py-1 font-mono text-xs text-muted">{l.raw}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
