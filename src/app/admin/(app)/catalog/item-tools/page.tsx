import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { trustedMsg } from "@/lib/url-message";
import { db, schema } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { bulkAction, duplicateAction, importAction, saveExtrasAction } from "./actions";
import { removeCollectionAction, saveCollectionAction, saveMarksAction, setParentAction } from "./more-actions";

export const metadata = { title: "Item Tools · Admin" };

/** New plan items (Dec 3, 2026): A195 A198 A216 A222 A232 A233 A234 A771 CR-4-6 CR-5.4-1, and (src/lib/catalog-more.ts)
 *  A191 A194 A215 A218 A220 A224 A236 A238. Owner only; not found while all Off. */
export default async function ItemToolsPage({ searchParams }: { searchParams: Promise<{ im?: string; ims?: string }> }) {
  await requireStaff(["owner"]);
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const L = await import("@/lib/item-tools");
  const M = await import("@/lib/catalog-more");
  if (!L.anyItemToolsOn(st) && !M.anyCatalogMoreOn(st)) notFound();
  const sp = await searchParams;
  const msg = trustedMsg(sp.im, sp.ims);
  const items = await L.catalogForTools();
  const cats = await db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories);
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const ex = L.itemExtrasOn(st) ? await L.extrasFor(items.map((i) => i.id)) : new Map();
  const fields = L.fieldNames(st);
  const bulk = L.itemBulkOn(st);
  const t = L.totals(items);
  const marksOn = M.itemMarksOn(st);
  const marks = marksOn ? await M.marksFor(items.map((i) => i.id)) : new Map<number, import("@/lib/catalog-more").ItemMarks>();
  const parents = M.catParentsOn(st) ? await M.categoryParents() : new Map<number, number>();
  const collections = M.catCollectionsOn(st) ? await M.listCollections() : [];
  const itemName = new Map(items.map((i) => [i.id, i.name]));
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
                  <td className="td font-semibold">{p.name}{e?.tags?.length ? <div className="text-xs text-muted">{e.tags.join(", ")}</div> : null}{e?.salesOnly ? <div className="text-xs font-bold">Sale Item</div> : null}{(() => {
                    const m = marks.get(p.id);
                    if (!m) return null;
                    const tags = [M.catBadgesOn(st) && m.badge ? `Badge: ${m.badge}` : "", M.catGiftCardOn(st) && m.giftCard ? "Gift Card Item" : "", M.catStaffOnlyOn(st) && m.staffOnly ? "Staff Only (Not on the Website)" : "", M.catVideoOn(st) && m.video ? "Has a Video" : ""].filter(Boolean);
                    return tags.length ? <div className="text-xs font-bold" data-item-marks={p.id}>{tags.join(" · ")}</div> : null;
                  })()}</td>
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
                    {marksOn && (() => {
                      const m = marks.get(p.id) ?? M.NO_MARKS(p.id);
                      return (
                        <details className="mt-1" data-item-more={p.id}>
                          <summary className="cursor-pointer text-xs text-navy underline">More Item Details</summary>
                          <form action={saveMarksAction} className="mt-2 grid gap-2 sm:grid-cols-2">
                            <input type="hidden" name="productId" value={p.id} />
                            {M.catBadgesOn(st) && <label className="block"><span className="label">Badge (Up to 20 Letters)</span><input name="badge" list="item-badges" defaultValue={m.badge} maxLength={20} className="input" /></label>}
                            {M.catVideoOn(st) && <label className="block"><span className="label">Video Link</span><input name="video" type="url" defaultValue={m.video} maxLength={300} placeholder="https://" className="input" /></label>}
                            {M.catPhotoCropOn(st) && (
                              <div className="grid grid-cols-3 gap-2 sm:col-span-2" data-photo-focus>
                                <label className="block"><span className="label">Focus Across (Percent)</span><input name="cropX" inputMode="numeric" defaultValue={m.cropX} className="input" /></label>
                                <label className="block"><span className="label">Focus Down (Percent)</span><input name="cropY" inputMode="numeric" defaultValue={m.cropY} className="input" /></label>
                                <label className="block"><span className="label">Zoom (100 to 300)</span><input name="zoom" inputMode="numeric" defaultValue={m.zoom} className="input" /></label>
                                {p.imageUrl && (
                                  <div className="col-span-3 h-24 w-32 overflow-hidden rounded border" aria-label="Photo preview">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={p.imageUrl} alt={`${p.name} photo preview`} className="h-full w-full object-cover" style={{ objectPosition: `${m.cropX}% ${m.cropY}%`, transform: `scale(${m.zoom / 100})`, transformOrigin: `${m.cropX}% ${m.cropY}%` }} />
                                  </div>
                                )}
                              </div>
                            )}
                            {M.catGiftCardOn(st) && <label className="flex items-center gap-2"><input type="checkbox" name="giftCard" value="1" defaultChecked={m.giftCard} /> Gift Card Item (Record Only)</label>}
                            {M.catStaffOnlyOn(st) && <label className="flex items-center gap-2"><input type="checkbox" name="staffOnly" value="1" defaultChecked={m.staffOnly} /> Staff Only (Not on the Website)</label>}
                            <button className="btn-ghost sm:w-fit" type="submit">Save More Item Details</button>
                          </form>
                        </details>
                      );
                    })()}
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
      {marksOn && <datalist id="item-badges">{M.BADGE_SUGGESTIONS.map((b) => <option key={b} value={b} />)}</datalist>}
      {M.catExportOn(st) && (
        <p className="card mb-4 p-4 text-sm" data-item-export>
          <a className="btn-ghost" href="/api/admin/catalog-export">Download Item List (Spreadsheet File)</a>
          <span className="ml-2 text-muted">Name, category, price, quantity, on or off, and photo link for every item not in Garbage. Each download is kept in the Activity log.</span>
        </p>
      )}
      {M.catParentsOn(st) && (
        <section className="card mb-4 p-4 text-sm" data-category-parents>
          <h2 className="font-bold">Parent Categories</h2>
          <p className="text-muted">Choose a main category for a sub-category. Two levels only. The website is not changed by this yet.</p>
          <ul className="mt-2 space-y-1">
            {M.groupCategories(cats, parents).map((g) => (
              <li key={g.main.id} data-category-group={g.main.id}>
                <b>{g.main.name}</b>
                {g.subs.length > 0 && <ul className="ml-5 list-disc">{g.subs.map((c) => <li key={c.id}>{c.name}</li>)}</ul>}
              </li>
            ))}
          </ul>
          <form action={setParentAction} className="mt-3 flex flex-wrap items-end gap-2">
            <label className="block"><span className="label">Category</span>
              <select name="categoryId" className="input">{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            </label>
            <label className="block"><span className="label">Parent Category</span>
              <select name="parentId" className="input"><option value="">Main Category (No Parent)</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            </label>
            <button className="btn-ghost" type="submit">Save Parent</button>
          </form>
        </section>
      )}
      {M.catCollectionsOn(st) && (
        <section className="card mb-4 p-4 text-sm" data-collections>
          <h2 className="font-bold">Collections</h2>
          <p className="text-muted">Hand-picked sets of items, for example Summer Favorites. The website does not show them yet.</p>
          {[...collections, null].map((c) => (
            <details key={c?.id ?? "new"} className="mt-2" open={!c && collections.length === 0}>
              <summary className="cursor-pointer font-semibold">{c ? `${c.name} (${c.productIds.length} Items)` : "New Collection"}</summary>
              {c && <p className="text-muted">{c.productIds.map((i) => itemName.get(i) ?? `Item ${i}`).join(", ") || "No items yet."}</p>}
              <form action={saveCollectionAction} className="mt-2">
                {c && <input type="hidden" name="collectionId" value={c.id} />}
                <label className="block"><span className="label">Collection Name</span><input name="name" defaultValue={c?.name ?? ""} maxLength={60} required className="input" /></label>
                <div className="mt-2 grid max-h-48 gap-1 overflow-y-auto sm:grid-cols-3">
                  {items.map((p) => <label key={p.id} className="flex items-center gap-2"><input type="checkbox" name="productIds" value={p.id} defaultChecked={c?.productIds.includes(p.id) ?? false} /> {p.name}</label>)}
                </div>
                <button className="btn-ghost mt-2" type="submit">Save Collection</button>
              </form>
              {c && <form action={removeCollectionAction} className="mt-1"><input type="hidden" name="collectionId" value={c.id} /><button className="text-xs text-muted underline" type="submit">Remove Collection</button></form>}
            </details>
          ))}
        </section>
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
