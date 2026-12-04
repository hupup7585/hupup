import Link from "next/link";
import { asc } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { trustedMsg } from "@/lib/url-message";
import { parseAccessoryNeeds } from "@/lib/accessory-needs";
import { MAX_BUFFER_DAYS, parseRentalBufferDays } from "@/lib/rental-buffer-days";
import { itemDisplayName } from "@/lib/item-name";
import { parsePackageContents } from "@/lib/package-contents";
import { saveAccessoryAction, saveBufferDaysAction, savePackageItemAction } from "./actions";

/**
 * Catalog > Stock Rules (Dec 3, 2026, Main's follow-up to WF-16 and CR-7): the accessories each item needs and the
 * cleaning days after pickup, item by item. The same settings as All Settings; each switch there decides if they count.
 */
export default async function StockRulesPage({ searchParams }: { searchParams: Promise<{ m?: string; ms?: string }> }) {
  await requireOwner("/admin/catalog/stock-rules");
  const sp = await searchParams;
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  const [cats, prods] = await Promise.all([
    db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories).orderBy(asc(schema.categories.sortOrder), asc(schema.categories.id)),
    db.select({ id: schema.products.id, name: schema.products.name, categoryId: schema.products.categoryId, active: schema.products.active }).from(schema.products).orderBy(asc(schema.products.sortOrder), asc(schema.products.id)),
  ]);
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const nameOf = (id: number) => {
    const p = prods.find((x) => x.id === id);
    return p ? itemDisplayName(catName.get(p.categoryId ?? 0) ?? "", p.name) : `Item number ${id} (no longer in Catalog)`;
  };
  const needs = parseAccessoryNeeds(s.accessoryNeeds);
  const buffers = parseRentalBufferDays(s.rentalBufferDays);
  const packages = parsePackageContents(s.packageContents);
  const msg = trustedMsg(sp.m, sp.ms);
  return (
    <div className="w-full">
      <Link href="/admin/catalog" className="text-sm font-semibold text-navy hover:underline">← Catalog</Link>
      <h1 className="mb-2 mt-2 text-2xl font-black sm:text-3xl">Stock Rules</h1>
      <p className="mb-4 text-sm text-muted">
        The accessories each unit of an item needs, and the cleaning days after pickup that keep a unit from being booked again.
        They count only while their switches are on in All Settings: accessories {s.accessoryStockCheck === true ? "are on" : "are off"}, cleaning days {s.rentalBuffersOn === true ? "are on" : "are off"}.
      </p>
      {msg && <p className="card mb-4 p-3 text-sm font-semibold" data-stock-rules-msg>{msg}</p>}
      <section id="categories" className="card mb-5 p-4 text-sm" data-stock-rules-categories>
        <h2 className="mb-2 font-bold">Cleaning Days for a Whole Category</h2>
        <p className="mb-2 text-muted">An item&rsquo;s own number below wins over its category. Empty: none.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {cats.map((c) => (
            <form key={c.id} action={saveBufferDaysAction} className="flex items-center gap-2">
              <input type="hidden" name="key" value={`c:${c.id}`} />
              <span className="flex-1 font-semibold">{c.name}</span>
              <input name="days" className="input w-20" inputMode="numeric" defaultValue={buffers.categories.get(c.id) ?? ""} aria-label={`Cleaning days after pickup for ${c.name}`} placeholder={`0 to ${MAX_BUFFER_DAYS}`} />
              <button className="btn-ghost px-3 py-1 text-xs">Save</button>
            </form>
          ))}
        </div>
      </section>
      {/* Main's follow-up to CR-2 (Dec 3, 2026): what each package contains (the packageContents setting) */}
      <section id="packages" className="card mb-5 p-4 text-sm" data-stock-rules-packages>
        <h2 className="mb-1 font-bold">Packages</h2>
        <p className="mb-2 text-muted">A package is booked only when every item in it is free. They count only while Packages Count the Items in Them is on in All Settings ({s.packagesOn === true ? "on" : "off"} now). A package cannot contain another package.</p>
        {[...packages].map(([pkg, list]) => (
          <div key={pkg} className="mb-2">
            <p className="font-semibold">{nameOf(pkg)}{s.packageLinkOn === true && <> <a className="text-xs font-normal text-navy underline" href={`/admin/pos?package=${pkg}`} data-package-link>New Booking with This Package</a></>}</p>
            <ul className="ml-4 space-y-1">
              {[...list].map(([item, units]) => (
                <li key={item} className="flex flex-wrap items-center gap-2">
                  <span>{nameOf(item)}: {units} in each package</span>
                  <form action={savePackageItemAction}>
                    <input type="hidden" name="packageId" value={pkg} />
                    <input type="hidden" name="itemId" value={item} />
                    <input type="hidden" name="units" value="0" />
                    <button className="text-xs font-semibold text-coral underline">Take Off</button>
                  </form>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <form action={savePackageItemAction} className="mt-2 flex flex-wrap items-center gap-2">
          <select name="packageId" className="input w-auto max-w-full" aria-label="Package" defaultValue="">
            <option value="">Package…</option>
            {prods.map((x) => <option key={x.id} value={x.id}>{nameOf(x.id)}</option>)}
          </select>
          <select name="itemId" className="input w-auto max-w-full" aria-label="Item in the Package" defaultValue="">
            <option value="">Item in It…</option>
            {prods.map((x) => <option key={x.id} value={x.id}>{nameOf(x.id)}</option>)}
          </select>
          <input name="units" className="input w-20" inputMode="numeric" defaultValue="1" aria-label="How Many in Each Package" />
          <button className="btn-ghost px-3 py-1 text-xs">Save Package Item</button>
        </form>
      </section>
      <section className="space-y-3" data-stock-rules-items>
        {prods.map((p) => {
          const list = needs.get(p.id) ?? [];
          return (
            <div key={p.id} id={`item-${p.id}`} className="card p-4 text-sm">
              <h2 className="font-bold">{nameOf(p.id)}{p.active ? "" : " (turned off in Catalog)"}</h2>
              <form action={saveBufferDaysAction} className="mt-2 flex flex-wrap items-center gap-2">
                <input type="hidden" name="key" value={String(p.id)} />
                <span>Cleaning Days After Pickup</span>
                <input name="days" className="input w-20" inputMode="numeric" defaultValue={buffers.products.get(p.id) ?? ""} aria-label={`Cleaning days after pickup for ${p.name}`} placeholder="Category" />
                <button className="btn-ghost px-3 py-1 text-xs">Save</button>
              </form>
              {list.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {list.map((n) => (
                    <li key={n.accessoryProductId} className="flex flex-wrap items-center gap-2">
                      <span>{nameOf(n.accessoryProductId)}: {n.qtyPerUnit} for each unit</span>
                      <form action={saveAccessoryAction}>
                        <input type="hidden" name="itemId" value={p.id} />
                        <input type="hidden" name="accessoryId" value={n.accessoryProductId} />
                        <input type="hidden" name="perUnit" value="0" />
                        <button className="text-xs font-semibold text-coral underline">Take Off</button>
                      </form>
                    </li>
                  ))}
                </ul>
              )}
              <form action={saveAccessoryAction} className="mt-2 flex flex-wrap items-center gap-2">
                <input type="hidden" name="itemId" value={p.id} />
                <select name="accessoryId" className="input w-auto max-w-full" aria-label={`Accessory for ${p.name}`} defaultValue="">
                  <option value="">Add an Accessory…</option>
                  {prods.filter((x) => x.id !== p.id).map((x) => (
                    <option key={x.id} value={x.id}>{nameOf(x.id)}</option>
                  ))}
                </select>
                <input name="perUnit" className="input w-20" inputMode="numeric" defaultValue="1" aria-label="How many for each unit" />
                <button className="btn-ghost px-3 py-1 text-xs">Save Accessory</button>
              </form>
            </div>
          );
        })}
      </section>
    </div>
  );
}
