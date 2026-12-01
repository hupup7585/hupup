"use client";

import { useState, useTransition } from "react";
import { addCatalogServiceAction, updateCatalogServiceAction, type CatalogResult } from "./actions";

type Row = { id: number; name: string; priceCents: number; additionalPriceCents: number | null; outsideKjExtraCents: number | null; taxable: boolean; active: boolean };
const dollars = (c: number) => (c / 100).toFixed(2);

function RowForm({ row }: { row: Row }) {
  const [v, setV] = useState({ name: row.name, price: dollars(row.priceCents), additional: row.additionalPriceCents === null ? "" : dollars(row.additionalPriceCents), outsideExtra: row.outsideKjExtraCents === null ? "" : dollars(row.outsideKjExtraCents), taxable: row.taxable, active: row.active });
  const [msg, setMsg] = useState<CatalogResult | null>(null);
  const [pending, start] = useTransition();
  const save = (next = v) => start(async () => setMsg(await updateCatalogServiceAction(row.id, next)));
  return (
    <li className={`grid items-center gap-2 py-3 sm:grid-cols-[1.6fr_0.7fr_0.7fr_0.7fr_auto_auto_auto] ${v.active ? "" : "opacity-60"}`} data-catalog-row={row.id}>
      <input className="input" value={v.name} maxLength={80} onChange={(e) => setV({ ...v, name: e.target.value })} aria-label="Service name" />
      <input className="input" inputMode="decimal" value={v.price} onChange={(e) => setV({ ...v, price: e.target.value })} aria-label="Price ($)" />
      {/* Abraham, Dec 1, 2026, 3:49 PM ET: each additional item's price (blank = no extra charge) */}
      <input className="input" inputMode="decimal" placeholder="Additional item" value={v.additional} onChange={(e) => setV({ ...v, additional: e.target.value })} aria-label="Additional item price ($)" title="Additional item price ($): charged for each item after the first; blank = no extra charge" data-catalog-additional />
      {/* Abraham, Dec 1, 2026, 3:53 PM ET: outside Kiryas Joel the first item costs this much more (blank = no extra) */}
      <input className="input" inputMode="decimal" placeholder="Outside KJ extra" value={v.outsideExtra} onChange={(e) => setV({ ...v, outsideExtra: e.target.value })} aria-label="Outside KJ extra for first item ($)" title="Outside KJ extra for first item ($): added to the first item's price when the delivery address is outside Kiryas Joel; blank = no extra" data-catalog-outside-extra />
      <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={v.taxable} onChange={(e) => setV({ ...v, taxable: e.target.checked })} /> Taxable</label>
      <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={v.active} onChange={(e) => { const next = { ...v, active: e.target.checked }; setV(next); save(next); }} data-catalog-active /> On</label>
      <button type="button" className="btn-dark" disabled={pending} onClick={() => save()}>Save</button>
      {msg && <p className={`text-sm font-semibold sm:col-span-7 ${msg.ok ? "text-[#13895C]" : "text-coral-dark"}`} role="status">{msg.message}</p>}
    </li>
  );
}

/** The Owner's Services list: add, change the name or price, taxable, and turn on or off (never deleted). */
export default function ServicesList({ rows }: { rows: Row[] }) {
  const [v, setV] = useState({ name: "", price: "", additional: "", outsideExtra: "", taxable: true });
  const [msg, setMsg] = useState<CatalogResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-5">
      <div className="card p-5" data-catalog-add>
        <h2 className="mb-3 font-bold">Add a Service</h2>
        <div className="grid items-center gap-2 sm:grid-cols-[1.6fr_0.7fr_0.7fr_0.7fr_auto_auto]">
          <input className="input" placeholder="Name, for example Setup" maxLength={80} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} aria-label="New service name" />
          <input className="input" placeholder="Price, for example 50.00" inputMode="decimal" value={v.price} onChange={(e) => setV({ ...v, price: e.target.value })} aria-label="New service price ($)" />
          <input className="input" placeholder="Additional item price" inputMode="decimal" value={v.additional} onChange={(e) => setV({ ...v, additional: e.target.value })} aria-label="New service additional item price ($)" title="Charged for each item after the first; blank = no extra charge" />
          <input className="input" placeholder="Outside KJ extra" inputMode="decimal" value={v.outsideExtra} onChange={(e) => setV({ ...v, outsideExtra: e.target.value })} aria-label="New service outside KJ extra for first item ($)" title="Added to the first item's price outside Kiryas Joel; blank = no extra" />
          <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={v.taxable} onChange={(e) => setV({ ...v, taxable: e.target.checked })} /> Taxable</label>
          <button
            type="button"
            className="btn-dark"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await addCatalogServiceAction(v);
                setMsg(r);
                if (r.ok) setV({ name: "", price: "", additional: "", outsideExtra: "", taxable: true });
              })
            }
          >
            Add
          </button>
        </div>
        {msg && <p className={`mt-2 text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral-dark"}`} role="status">{msg.message}</p>}
      </div>
      <div className="card p-5">
        <h2 className="mb-1 font-bold">Services ({rows.length})</h2>
        <p className="text-sm text-muted">Change a name or price and press Save. Additional item price: charged for each item after the first on an order (Setup: first item at the price, each additional item at this price); blank = no extra charge. Outside KJ extra for first item: added to the first item's price when the delivery address is outside Kiryas Joel (the same check as the delivery price); blank = no extra. Turn a service off to hide it from Add Service; orders that already have it keep their price.</p>
        {rows.length ? (
          <ul className="mt-2 divide-y divide-line" data-catalog-list>
            {rows.map((r) => <RowForm key={r.id} row={r} />)}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted">No services yet. Add the first one above.</p>
        )}
      </div>
    </div>
  );
}
