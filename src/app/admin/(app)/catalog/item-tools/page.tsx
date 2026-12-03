import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { trustedMsg } from "@/lib/url-message";
import { db, schema } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { bulkAction, duplicateAction, importAction, saveExtrasAction } from "./actions";

export const metadata = { title: "Item Tools · Admin" };

/** New plan items (Dec 3, 2026): A195 A198 A216 A222 A232 A233 A234 A771 CR-4-6 CR-5.4-1. Owner only; not found while all Off. */
export default async function ItemToolsPage({ searchParams }: { searchParams: Promise<{ im?: string; ims?: string }> }) {
  await requireStaff(["owner"]);
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const L = await import("@/lib/item-tools");
  if (!L.anyItemToolsOn(st)) notFound();
  const sp = await searchParams;
  const msg = trustedMsg(sp.im, sp.ims);
  const items = await L.catalogForTools();
  const cats = await db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories);
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const ex = L.itemExtrasOn(st) ? await L.extrasFor(items.map((i) => i.id)) : new Map();
  const fields = L.fieldNames(st);
  const bulk = L.itemBulkOn(st);
  const t = L.totals(items);
  return (
    <div className="w-full">
      <h1 className="mb-4 text-2xl font-black sm:text-3xl">Item Tools</h1>
      <p className="mb-3 text-sm text-muted">Items copied or added here start turned off in Catalog, so they are not on the website or the phone line until you turn them on there.</p>
      {msg && <p className="card mb-4 p-3 text-sm font-semibold" role="status">{msg}</p>}
      <div className="card mb-4 overflow-x-auto p-4">
        <table className="w-full min-w-[640px] text-sm" data-item-tools-list>
          <thead>
            <tr>
              {bulk && <th className="th"><span className="sr-only">Tick</span></th>}
              <th className="th">Item</th><th className="th">Category</th><th className="th">Price</th><th className="th">Units</th><th className="th">On</th>
              <th className="th"><span className="sr-only">Tools</span></th>
            </tr>
          </thead>
          <tbody>
            {items.map((p) => {
              const e = ex.get(p.id);
              return (
                <tr key={p.id}>
                  {bulk && <td className="td"><input type="checkbox" name="ids" value={p.id} form="item-bulk" aria-label={`Tick ${p.name}`} /></td>}
                  <td className="td font-semibold">{p.name}{e?.tags?.length ? <div className="text-xs text-muted">{e.tags.join(", ")}</div> : null}{e?.salesOnly ? <div className="text-xs font-bold">Sale Item</div> : null}</td>
                  <td className="td">{catName.get(p.categoryId) ?? ""}</td>
                  <td className="td">{formatMoney(p.priceCents)}</td>
                  <td className="td">{p.quantity}</td>
                  <td className="td">{p.active ? "Yes" : "No"}</td>
                  <td className="td">
                    {L.itemDuplicateOn(st) && (
                      <form action={duplicateAction}><input type="hidden" name="productId" value={p.id} /><button className="btn-ghost px-2 py-1 text-xs" type="submit">Duplicate</button></form>
                    )}
                    {L.itemExtrasOn(st) && (
                      <details className="mt-1" data-item-extras={p.id}>
                        <summary className="cursor-pointer text-xs text-navy underline">Staff Details</summary>
                        <form action={saveExtrasAction} className="mt-2 grid gap-2 sm:grid-cols-2">
                          <input type="hidden" name="productId" value={p.id} />
                          <label className="block"><span className="label">Tags (Commas Between)</span><input name="tags" defaultValue={(e?.tags ?? []).join(", ")} maxLength={400} className="input" /></label>
                          <label className="block"><span className="label">Staff Photo Link</span><input name="staffPhotoUrl" defaultValue={e?.staffPhotoUrl ?? ""} maxLength={500} className="input" /></label>
                          <label className="block"><span className="label">Weight (Pounds)</span><input name="weightLbs" inputMode="numeric" defaultValue={e?.weightLbs ?? ""} className="input" /></label>
                          <label className="block"><span className="label">Youngest Age</span><input name="minAge" inputMode="numeric" defaultValue={e?.minAge ?? ""} className="input" /></label>
                          {fields.map((f) => <label key={f} className="block"><span className="label">{f}</span><input name={`field:${f}`} defaultValue={e?.custom?.[f] ?? ""} maxLength={200} className="input" /></label>)}
                          <label className="block sm:col-span-2"><span className="label">Setup Steps</span><textarea name="setupSteps" defaultValue={e?.setupSteps ?? ""} maxLength={2000} rows={3} className="input" /></label>
                          <label className="block sm:col-span-2"><span className="label">Inspection Checklist (One a Line)</span><textarea name="inspection" defaultValue={e?.inspection ?? ""} maxLength={2000} rows={3} className="input" /></label>
                          <label className="block sm:col-span-2"><span className="label">Inside Notes</span><textarea name="insideNotes" defaultValue={e?.insideNotes ?? ""} maxLength={2000} rows={2} className="input" /></label>
                          <label className="flex items-center gap-2"><input type="checkbox" name="salesOnly" value="1" defaultChecked={e?.salesOnly ?? false} /> Sale Item (Not Rented)</label>
                          <button className="btn-ghost sm:w-fit" type="submit">Save Staff Details</button>
                        </form>
                      </details>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          {L.itemTotalsOn(st) && (
            <tfoot data-item-totals>
              <tr className="font-bold">
                {bulk && <td className="td" />}
                <td className="td">{t.items} items ({t.on} on)</td><td className="td" /><td className="td">Worth {formatMoney(t.valueCents)}</td><td className="td">{t.units}</td><td className="td" /><td className="td" />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {bulk && (
        <form id="item-bulk" action={bulkAction} className="card mb-4 flex flex-wrap items-end gap-2 p-4 text-sm" data-item-bulk>
          <h2 className="w-full font-bold">For the Ticked Items</h2>
          <label className="block"><span className="label">Change</span>
            <select name="op" className="input"><option value="category">Move to Category</option><option value="off">Turn Off</option><option value="tag">Add a Tag</option></select>
          </label>
          <label className="block"><span className="label">Category or Tag</span><input name="value" list="item-cats" className="input" /></label>
          <datalist id="item-cats">{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</datalist>
          <button className="btn-ghost" type="submit">Change Ticked Items</button>
          <p className="w-full text-muted">For Move to Category, pick the category from the list. Prices are never changed here, and items are never turned on here.</p>
        </form>
      )}
      {L.itemImportOn(st) && (
        <form action={importAction} className="card mb-4 p-4 text-sm" data-item-import>
          <h2 className="font-bold">Add Items From a Spreadsheet</h2>
          <p className="text-muted">Copy the rows from Excel or Google Sheets and paste them here: Name, Category, Price, Quantity. Up to 200 rows. If any row has a mistake, nothing is added and the line is named.</p>
          <textarea name="rows" rows={6} maxLength={40000} className="input mt-2" aria-label="Rows to add" />
          <button className="btn-ghost mt-2" type="submit">Add Items (Turned Off)</button>
        </form>
      )}
    </div>
  );
}
