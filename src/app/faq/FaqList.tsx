"use client";

import { useState } from "react";
import { faqMatches, type FaqItem, type FaqWords } from "@/lib/faq";
import { titleCase } from "@/lib/title-case";

/** New plan P1-11: the questions, with a search box from the Owner's number of questions (11 = today). */
export default function FaqList({ items, words, searchFrom }: { items: FaqItem[]; words: Pick<FaqWords, "search" | "none">; searchFrom: number }) {
  const [q, setQ] = useState("");
  const shown = faqMatches(items, q);
  return (
    <div className="space-y-6">
      {items.length >= searchFrom && (
        <label className="block text-lg font-semibold">
          {titleCase(words.search)}
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} data-faq-search className="mt-1 w-full rounded-xl border-2 border-hu-deep/30 bg-white px-4 py-3 text-lg focus:border-hu-deep focus:outline-none" />
        </label>
      )}
      {shown.length === 0 ? (
        <p role="status" data-faq-none className="text-lg">{words.none}</p>
      ) : (
        <dl className="space-y-5" data-faq-list>
          {shown.map((x, i) => (
            <div key={i} className="rounded-2xl border border-hu-deep/10 bg-white p-5">
              <dt className="text-xl font-bold">{x.q}</dt>
              <dd className="mt-2 text-lg leading-relaxed">{x.a}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
