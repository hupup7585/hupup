"use client";

import { useState } from "react";
import { parseReceiptText } from "@/lib/books-receipt-text-parse";

/**
 * Books Spec P2-47: paste a receipt's text; the store, date, total and sales tax found are filled into the Record an
 * Expense form (id "expense-entry") for the person to check. Read in the browser only: the text is never sent or saved.
 */
export default function ReceiptTextBox() {
  const [text, setText] = useState("");
  const [found, setFound] = useState<string | null>(null);
  const fill = () => {
    const s = parseReceiptText(text);
    const form = document.getElementById("expense-entry") as HTMLFormElement | null;
    const set = (name: string, v: string | null) => {
      const el = form?.elements.namedItem(name) as HTMLInputElement | null;
      if (el && v !== null) el.value = v;
    };
    set("date", s.date);
    set("amount", s.totalCents !== null ? (s.totalCents / 100).toFixed(2) : null);
    set("party", s.vendor);
    set("notes", s.taxCents !== null ? `Sales tax on the receipt ${(s.taxCents / 100).toFixed(2)}` : null);
    const $ = (c: number | null) => (c === null ? "not found" : `$${(c / 100).toFixed(2)}`);
    setFound(`Found: ${s.vendor ?? "no store name"} · ${s.date ?? "no date"} · total ${$(s.totalCents)} · sales tax ${$(s.taxCents)}. Check them below before you press Save Entry.`);
  };
  return (
    <div className="space-y-2" data-receipt-text>
      <textarea rows={4} maxLength={4000} className="input w-full text-sm" aria-label="Receipt Text" placeholder="Never paste a full card number" value={text} onChange={(e) => setText(e.target.value)} />
      <button type="button" className="btn-secondary" onClick={fill} disabled={!text.trim()}>Fill in From the Text</button>
      {found && <p className="text-sm" role="status" data-receipt-suggestion>{found}</p>}
    </div>
  );
}
