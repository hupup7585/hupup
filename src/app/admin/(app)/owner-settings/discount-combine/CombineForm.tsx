"use client";

import { useState } from "react";
import type { CombineConfig, DiscountKey } from "@/lib/discount-combine";

/** Each discount: Can Combine with Other Discounts Yes / No; with Yes, the list of the others to tick. */
export default function CombineForm(props: { keys: DiscountKey[]; names: Record<DiscountKey, string>; value: CombineConfig; action: (f: FormData) => void }) {
  const [yes, setYes] = useState<Record<string, boolean>>(Object.fromEntries(props.keys.map((k) => [k, props.value[k].combine])));
  return (
    <form action={props.action} className="space-y-3">
      {props.keys.map((k) => (
        <section key={k} className="card p-4" data-combine={k}>
          <h2 className="font-bold">{props.names[k]}</h2>
          <fieldset className="mt-2">
            <legend className="text-sm font-semibold">Can Combine with Other Discounts</legend>
            <div className="mt-1 flex gap-4">
              <label className="flex items-center gap-1">
                <input type="radio" name={`${k}.combine`} value="no" checked={!yes[k]} onChange={() => setYes({ ...yes, [k]: false })} /> No
              </label>
              <label className="flex items-center gap-1">
                <input type="radio" name={`${k}.combine`} value="yes" checked={Boolean(yes[k])} onChange={() => setYes({ ...yes, [k]: true })} /> Yes
              </label>
            </div>
          </fieldset>
          {yes[k] && (
            <fieldset className="mt-3" data-combine-list={k}>
              <legend className="text-sm font-semibold">May Combine With</legend>
              <div className="mt-1 grid gap-1 sm:grid-cols-2">
                {props.keys
                  .filter((x) => x !== k)
                  .map((x) => (
                    <label key={x} className="flex items-center gap-2">
                      <input type="checkbox" name={`${k}.with`} value={x} defaultChecked={props.value[k].with.includes(x)} /> {props.names[x]}
                    </label>
                  ))}
              </div>
            </fieldset>
          )}
        </section>
      ))}
      <button type="submit" className="btn-primary">
        Save
      </button>
    </form>
  );
}
