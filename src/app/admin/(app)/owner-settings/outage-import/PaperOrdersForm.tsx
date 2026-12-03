"use client";

import { useState, useTransition } from "react";
import { confirmPaperOrdersAction, dryRunPaperOrdersAction, type ImportResult } from "./actions";

const VERDICT: Record<string, string> = { book: "Would Book", booked: "Booked", taken: "Taken", bad: "Bad Line" };
const TONE: Record<string, string> = { book: "text-[#13895C]", booked: "text-[#13895C]", taken: "text-coral", bad: "text-[#8A5A00]" };

/** CR-17: paste, check (dry run), then book the lines marked Would Book. */
export default function PaperOrdersForm() {
  const [text, setText] = useState("");
  const [checked, setChecked] = useState<string | null>(null); // the text the last dry run checked
  const [result, setResult] = useState<ImportResult | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const canBook = !done && checked === text && result?.ok === true && result.lines.some((l) => l.verdict === "book");
  const check = () =>
    start(async () => {
      const r = await dryRunPaperOrdersAction(text);
      setResult(r);
      setChecked(text);
      setDone(false);
    });
  const book = () => {
    if (!confirm("Book every line marked Would Book? No payment is taken and nothing is sent to the customers.")) return;
    start(async () => {
      setResult(await confirmPaperOrdersAction(text));
      setDone(true);
    });
  };
  return (
    <div className="card space-y-4 p-5" data-paper-orders>
      <label className="block">
        <span className="label">Orders Written on Paper (One per Line)</span>
        <textarea
          className="input min-h-48 font-mono text-sm"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setDone(false);
          }}
          data-paper-lines
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-ghost" disabled={pending || !text.trim()} onClick={check} data-dry-run>
          {pending ? "Checking..." : "Check Lines (Nothing Is Saved)"}
        </button>
        <button type="button" className="btn-dark" disabled={pending || !canBook} onClick={book} data-confirm-import>
          Book the Lines Marked Would Book
        </button>
      </div>
      {result && !result.ok && (
        <p role="status" className="text-sm font-semibold text-coral">
          {result.message}
        </p>
      )}
      {result?.ok && (
        <div className="overflow-x-auto" role="status">
          <p className="mb-2 text-sm font-semibold">
            {done ? "Done. " : "Dry run, nothing saved. "}
            {(["book", "booked", "taken", "bad"] as const)
              .map((v) => ({ v, n: result.lines.filter((l) => l.verdict === v).length }))
              .filter((x) => x.n)
              .map((x) => `${VERDICT[x.v]}: ${x.n}`)
              .join(", ")}
          </p>
          <table className="w-full text-left text-sm" data-import-results>
            <thead>
              <tr>
                <th className="py-1 pr-3">Line</th>
                <th className="py-1 pr-3">Result</th>
                <th className="py-1 pr-3">Why</th>
                <th className="py-1">Order as Pasted</th>
              </tr>
            </thead>
            <tbody>
              {result.lines.map((l) => (
                <tr key={l.n} className="border-t align-top" data-verdict={l.verdict}>
                  <td className="py-1 pr-3">{l.n}</td>
                  <td className={`py-1 pr-3 font-bold ${TONE[l.verdict]}`}>{VERDICT[l.verdict]}</td>
                  <td className="py-1 pr-3">
                    {l.orderId ? (
                      <a className="font-semibold text-navy underline" href={`/admin/orders/${l.orderId}`}>
                        {l.why}
                      </a>
                    ) : (
                      l.why
                    )}
                  </td>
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
