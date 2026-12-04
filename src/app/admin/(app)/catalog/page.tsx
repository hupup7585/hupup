import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { asc } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { Category, Product } from "@/lib/db/schema";
import { formatMoney } from "@/lib/money";
import { cancelScheduledPriceAction, discardDraftAction, scheduleBulkPriceAction, publishDraftAction, restoreCatalogChangeAction, saveProductDraftAction, saveCategoryAction, saveProductAction, schedulePriceAction, trashProductAction } from "./actions";
import { dualDate } from "@/lib/dual-date";
import PhotoUpload from "./PhotoUpload";
import { cropShape } from "@/lib/photo-crop";
import LaserAddonsBlock from "./LaserAddonsBlock";
import { categoryKind, parseItemTypes } from "@/lib/item-types";
import { getSettings } from "@/lib/settings";
import { itemTaxCategory, parseTaxCategories, taxCategoriesOn } from "@/lib/tax-categories";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { Trash2 } from "lucide-react";
import { balloonEntry, balloonMenu, balloonSlots, type BalloonMenuEntry } from "@/lib/ivr/balloon-menu";
import { balloonCategoryProducts } from "@/lib/balloon-admin";
import Segmented from "@/components/Segmented";

function CategoryForm({ c }: { c?: Category }) {
  return (
    <form action={saveCategoryAction} className="grid gap-3 sm:grid-cols-6">
      {c && <input type="hidden" name="id" value={c.id} />}
      <div className="sm:col-span-3">
        <label className="label">Name *</label>
        <input name="name" defaultValue={c?.name} className="input" required />
        {/* deep check A-13 (Dec 3, 2026): prices and the phone find laser tag and paddle boats by these words in the name */}
        <label className="mt-1 flex items-start gap-2 text-xs text-muted" data-rule-kind-ok>
          <input type="checkbox" name="ruleKindOk" className="mt-0.5" />
          <span>Prices find laser tag and paddle boats by the words &quot;laser&quot; and &quot;paddle&quot; in this name. Tick to save a name that adds or drops those words anyway.</span>
        </label>
      </div>
      <div><label className="label">Phone Key</label><input name="ivrDigit" type="number" min={1} max={7} defaultValue={c?.ivrDigit ?? ""} className="input" placeholder="1-7" /></div>
      <div><label className="label">Sort</label><input name="sortOrder" type="number" defaultValue={c?.sortOrder ?? 0} className="input" /></div>
      <div className="sm:col-span-3"><label className="label">Spoken on Phone As</label><input name="spokenName" defaultValue={c?.spokenName} className="input" placeholder="e.g. Laser Tag and Inflatable Mazes" /></div>
      <div className="sm:col-span-6"><label className="label">Description (Landing Page)</label><input name="description" defaultValue={c?.description} className="input" /></div>
      <div className="flex items-center gap-2 font-semibold sm:col-span-4"><Segmented name="active" defaultOn={c?.active ?? true} ariaLabel="Active (shown on website & phone)" /> Active (shown on website & phone)</div>
      <label className="flex items-center gap-2 text-xs font-semibold sm:col-span-6" data-allow-contraction><input type="checkbox" name="allowContraction" /> Approved Exception: Keep the Contraction (only for words Abraham approved exactly)</label>
      <button className="btn-dark sm:col-span-2">{c ? "Save Category" : "Add Category"}</button>
    </form>
  );
}

function ProductForm({ p, categories, categoryId, menu, draftsOn, detailFields, taxCategories, detailsPublicOn }: { p?: Product; categories: Category[]; categoryId?: number; menu?: readonly BalloonMenuEntry[]; draftsOn?: boolean; detailFields?: string[]; taxCategories?: { name: string; taxed: boolean }[]; detailsPublicOn?: boolean }) {
  const entry = p ? balloonEntry(p.name, menu) : null;
  return (
    <form action={saveProductAction} className="grid gap-3 sm:grid-cols-6">
      {p && <input type="hidden" name="id" value={p.id} />}
      <div className="sm:col-span-3">
        <label className="label">Item Name *</label>
        <input name="name" defaultValue={p?.name} className="input" required />
        {/* S22 (Nov 29, 2026): the phone's jumping balloons menu finds each balloon by its name */}
        {p && entry && (
          <label className="mt-1 flex items-start gap-2 text-xs text-muted" data-phone-menu-rename>
            <input type="checkbox" name="phoneMenuOk" className="mt-0.5" />
            <span>On the phone as key {entry.key} (item {entry.number}), found by this name. A new name takes it off the phone menu until its recordings are changed; tick to rename anyway.</span>
          </label>
        )}
      </div>
      <div className="sm:col-span-3">
        <label className="label">Category *</label>
        <select aria-label="Category" name="categoryId" defaultValue={p?.categoryId ?? categoryId} className="input">
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <div className="sm:col-span-2"><label className="label">Price per Rental ($) *</label><input name="price" defaultValue={p ? (p.priceCents / 100).toFixed(2) : ""} className="input" inputMode="decimal" required /></div>
      <div className="sm:col-span-2"><label className="label">Units Owned *</label><input name="quantity" type="number" min={0} defaultValue={p?.quantity ?? 1} className="input" required /></div>
      {/* Item 41 (Dec 2, 2026): shared stock. Items with the same group name share one unit (booked together at most the units owned a day). */}
      <div className="sm:col-span-2"><label className="label">Shares Stock with (Group Name)</label><input name="stockGroup" defaultValue={p?.stockGroup ?? ""} maxLength={40} placeholder="Blank: its own stock" className="input" list="stock-groups" data-stock-group /></div>
      <div className="sm:col-span-2"><label className="label">Phone Menu Order</label><input name="sortOrder" type="number" defaultValue={p?.sortOrder ?? 0} className="input" /></div>
      <div className="sm:col-span-2" data-size-order>
        <label className="label" htmlFor={`size-${p?.id ?? "new"}`}>Size Order (1 = Smallest)</label>
        <input id={`size-${p?.id ?? "new"}`} name="sizeOrder" type="number" min={1} max={99} defaultValue={p?.sizeOrder ?? ""} className="input" placeholder="Leave empty if not a size" />
        <span className="mt-1 block text-xs text-muted">When this item is booked, the phone line offers the next size up or down in the same category.</span>
      </div>
      <div className="sm:col-span-4"><label className="label">Description</label><input name="description" defaultValue={p?.description} className="input" /></div>
      <div className="sm:col-span-2" data-dimensions><label className="label">Dimensions</label><input name="dimensions" defaultValue={p?.dimensions} className="input" placeholder="e.g. 15 by 15 feet" maxLength={120} /></div>
      <div className="sm:col-span-6"><label className="label">What the Phone Voice Says for “Hear Description”</label><textarea aria-label="What the Phone Voice Says for Hear Description" name="spokenDescription" defaultValue={p?.spokenDescription} rows={2} className="input" /></div>
      {/* New plan WF-5-13..16 / WF-12-2: equipment details (staff only; never on the website or the phone) */}
      {p && detailFields && detailFields.length > 0 && (
        <fieldset className="grid gap-2 rounded-xl border border-line p-3 sm:col-span-6 sm:grid-cols-4" data-equipment-details>
          <legend className="px-1 text-sm font-bold">{detailsPublicOn ? "Equipment Details (Staff Only Unless Ticked)" : "Equipment Details (Staff Only)"}</legend>
          <input type="hidden" name="detailsBox" value="1" />
          {detailsPublicOn && <input type="hidden" name="detailsPublicBox" value="1" />}
          {detailFields.map((f) => (
            <div key={f} className="block text-sm">
              <label className="block"><span className="label">{f}</span><input name={`detail:${f}`} defaultValue={((p.details ?? {}) as Record<string, string>)[f] ?? ""} maxLength={120} className="input" /></label>
              {/* New plan WF-26: a detail shows on the website only when ticked here (not ticked = internal) */}
              {detailsPublicOn && (
                <label className="mt-1 flex items-center gap-2 text-xs" data-detail-public={f}>
                  <input type="checkbox" name={`detailPublic:${f}`} value="1" defaultChecked={Array.isArray(p.detailsPublic) && p.detailsPublic.includes(f)} /> Show on Website
                </label>
              )}
            </div>
          ))}
        </fieldset>
      )}
      {/* New plan WF-34: the item's tax category (staff only; only while taxCategoriesOn is on) */}
      {p && taxCategories && taxCategories.length > 0 && (
        <div className="sm:col-span-3" data-tax-category>
          <input type="hidden" name="taxBox" value="1" />
          <label className="label" htmlFor={`taxcat-${p.id}`}>Tax Category</label>
          <select id={`taxcat-${p.id}`} name="taxCategory" defaultValue={itemTaxCategory(p.details) ?? ""} className="input">
            <option value="">No Category (Taxed)</option>
            {taxCategories.map((c) => <option key={c.name} value={c.name}>{c.name} ({c.taxed ? "Taxed" : "Not Taxed"})</option>)}
          </select>
        </div>
      )}
      <div className="sm:col-span-4 text-sm text-muted">{p ? "Photo: use Upload photo above this form." : "Add the item first, then upload its photo."}</div>
      <div className="flex items-end gap-4 pb-2 sm:col-span-2">
        <div className="flex items-center gap-2 font-semibold"><Segmented name="active" defaultOn={p?.active ?? true} ariaLabel="Active" /> Active</div>
        {/* Mini garbage can next to Active (Abraham, Nov 17, 2026): asks first, then the item comes off the list */}
        {p && (
          <ConfirmSubmit
            formAction={trashProductAction}
            message={`Put "${p.name}" in Garbage? It comes off the catalog list, the website and the phone menu. You can restore it from Garbage.`}
            title="Put in Garbage"
            aria-label={`Put ${p.name} in Garbage`}
            data-trash-in-form
            className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-white text-coral hover:border-coral hover:bg-coral/10"
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </ConfirmSubmit>
        )}
      </div>
      <label className="flex items-center gap-2 text-xs font-semibold sm:col-span-6" data-allow-contraction><input type="checkbox" name="allowContraction" /> Approved Exception: Keep the Contraction (only for words Abraham approved exactly)</label>
      <button className={`btn-dark ${draftsOn && p ? "sm:col-span-3" : "sm:col-span-6"}`}>{p ? "Save Item" : "Add Item"}</button>
      {/* New plan WF-3.3-2: keep the changes as a draft; the live item is not changed until Publish Draft */}
      {draftsOn && p && (
        <button formAction={saveProductDraftAction} className="btn-ghost sm:col-span-3" data-save-draft>Save as Draft</button>
      )}
    </form>
  );
}

export default async function CatalogPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; bpCat?: string; bpMode?: string; bpValue?: string; bpFrom?: string; bpReason?: string }> }) {
  await requireOwner("/admin/catalog"); // Owner only (finances, catalog, hotline prompts)
  const sp = await searchParams;
  const [cats, prods] = await Promise.all([
    db.select().from(schema.categories).orderBy(asc(schema.categories.sortOrder), asc(schema.categories.id)),
    db.select().from(schema.products).orderBy(asc(schema.products.sortOrder), asc(schema.products.id)),
  ]);
  // item 52: the laser tag add-ons category (Catalog > Item types, else by its name)
  const st = await getSettings();
  const types = parseItemTypes(st.itemTypes);
  // New plan WF-6-1: price history, and scheduled prices (applied here too when one is due, while the switch is on)
  const pp = await import("@/lib/product-prices");
  const schedOn = (st as { priceHistoryOn?: unknown }).priceHistoryOn === true;
  if (schedOn) await pp.applyDuePrices().catch(() => 0);
  // Admin idea #9 (bulkPriceChangeOn, Off): the bulk change form, and its list of new prices before saving
  const BP = await import("@/lib/bulk-price");
  const bulkOn = BP.bulkPriceOn(st as unknown as Record<string, unknown>);
  const bulkIn = { categoryId: Number(sp.bpCat) || 0, mode: (sp.bpMode === "amount" ? "amount" : "percent") as "amount" | "percent", value: Number(String(sp.bpValue ?? "").replace(/[$,%\s]/g, "")), round: BP.bulkRoundOf((st as { bulkPriceRound?: unknown }).bulkPriceRound), effectiveFrom: String(sp.bpFrom ?? ""), reason: String(sp.bpReason ?? "").slice(0, 300) };
  const bulkAsked = bulkOn && sp.bpValue !== undefined;
  const bulkProblem = bulkAsked ? BP.bulkProblem(bulkIn) : null;
  const bulkRows = bulkAsked && !bulkProblem ? await BP.bulkPreview(bulkIn) : [];
  const [upcoming, priceLog] = await Promise.all([schedOn ? pp.upcomingPrices().catch(() => []) : [], pp.recentPriceChanges().catch(() => [])]);
  // the phone's balloon menu as the Owner ordered it (Phone Line 9C item 22), not only the recorded keys
  // New plan WF-3.3-4: Catalog change history with Put Back, only while catalogHistoryOn is on
  const chMod = await import("@/lib/catalog-history");
  const historyOn = chMod.catalogHistoryOn(st as unknown as Record<string, unknown>);
  const changes = historyOn ? await chMod.recentCatalogChanges().catch(() => []) : [];
  // New plan WF-3.3-2: drafts of live items, only while catalogDraftsOn is on
  const drMod = await import("@/lib/catalog-drafts");
  const draftsOn = drMod.catalogDraftsOn(st as unknown as Record<string, unknown>);
  const drafts = new Map((draftsOn ? await drMod.openDrafts().catch(() => []) : []).map((d) => [d.productId, d]));
  const catName = (id: number) => cats.find((c) => c.id === id)?.name ?? `Category ${id}`;
  // New plan WF-5-13..16: equipment detail names for each category (only while equipmentDetailsOn is on)
  const idm = await import("@/lib/equipment-details");
  const detailsOn = idm.equipmentDetailsOn(st as unknown as Record<string, unknown>);
  // New plan WF-34: the Owner's tax categories (none while taxCategoriesOn is off)
  const taxCats = taxCategoriesOn(st as unknown as Record<string, unknown>) ? parseTaxCategories((st as unknown as Record<string, unknown>).taxCategoryList) : [];
  // New plan WF-26: a Show on Website tick per detail (only while equipmentDetailsPublicOn is on too)
  const detailsPublicOn = (await import("@/lib/equipment-details-public")).equipmentDetailsPublicOn(st as unknown as Record<string, unknown>);
  const detailFieldsOf = (catId: number) => (detailsOn ? idm.fieldsFor(catName(catId), (st as unknown as Record<string, unknown>).equipmentDetailFields) : []);
  const menu = balloonMenu(st as unknown as Record<string, unknown>);
  // Hotline item 47 (Dec 2, 2026): the phone reads every active balloon from Catalog; each one's real key, as on the phone
  const slots = balloonSlots(st as unknown as Record<string, unknown>, await balloonCategoryProducts());
  const isAddons = (c: Category) => categoryKind({ id: c.id, name: c.name }, types) === "laser_addons";
  // Item 41 (Dec 2, 2026): the shared-stock groups, with their items
  const groups = new Map<string, string[]>();
  for (const p of prods) if (p.stockGroup && !p.trashedAt) groups.set(p.stockGroup, [...(groups.get(p.stockGroup) ?? []), p.name]);
  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-black sm:text-3xl">Catalog</h1>
        <Link href="/admin/catalog/types" className="text-sm font-bold text-navy" data-item-types-link>Item Types</Link>
        <Link href="/admin/catalog/stock-rules" className="text-sm font-bold text-navy" data-stock-rules-link>Stock Rules</Link>
        {/* New plan items (Dec 3, 2026): Item Tools, only while one of its switches is on */}
        {await (async () => { const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>; return (await import("@/lib/item-tools")).anyItemToolsOn(st) || (await import("@/lib/catalog-more")).anyCatalogMoreOn(st); /* new plan A191 to A238 too */ })() && <Link href="/admin/catalog/item-tools" className="text-sm font-bold text-navy" data-item-tools-link>Item Tools</Link>}
      </div>
      <p className="mb-5 mt-1 text-muted">
        Categories with a phone key appear in the hotline menu automatically (“For Bounce Houses, press 1”). Items are read in phone-menu order (10 or more: item 10 is press 10). What callers get by email and text is on Catalog email & text.
      </p>
      <datalist id="stock-groups">{[...groups.keys()].map((g) => <option key={g} value={g} />)}</datalist>
      {groups.size > 0 && (
        <section className="card mb-5 p-4" data-stock-groups>
          <h2 className="text-lg font-extrabold">Shared Stock</h2>
          <p className="text-sm text-muted">Items in one group share one unit: together they are booked at most the units owned a day. Change an item&rsquo;s group in its Shares Stock With box.</p>
          <ul className="mt-2 space-y-1 text-sm">{[...groups].map(([g, names]) => <li key={g}><b>{g}:</b> {names.join(", ")}</li>)}</ul>
        </section>
      )}
      {sp.ok && <p className="mb-4 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]">{sp.ok}</p>}
      {sp.error && <p className="mb-4 rounded-xl bg-coral/10 p-3 font-semibold text-coral-dark">{sp.error}</p>}
      {cats.map((c) => {
        const items = prods.filter((p) => p.categoryId === c.id && !p.trashedAt);
        // the jumping balloons category: the one whose items are on the phone's balloon menu (S22)
        const balloons = items.some((p) => balloonEntry(p.name, menu) || slots.some((x) => x.productId === p.id));
        return (
          <section key={c.id} className={`card mb-5 p-5 ${c.active ? "" : "opacity-60"}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-black">
                {c.name}{" "}
                <span className="ml-2 rounded-full bg-bg px-2.5 py-1 text-xs font-bold text-muted">
                  {c.ivrDigit ? `Phone Key ${c.ivrDigit}` : "Not on Phone Menu"}
                </span>
                {/* the phone menu reads categories on keys 1 to 7 (8 is schools, corporate events and organizations) */}
                {c.ivrDigit !== null && c.ivrDigit > 7 && <span className="ml-2 rounded-full bg-[#FFE6E4] px-2.5 py-1 text-xs font-bold text-[#C83A2F]" data-category-key-unreachable>Callers Can&rsquo;t Reach Key {c.ivrDigit}: Choose 1 to 7</span>}
                {!c.active && <span className="ml-2 text-xs font-bold text-coral">Inactive</span>}
              </h2>
            </div>
            <details className="mt-2">
              <summary className="cursor-pointer text-sm font-bold text-navy underline-offset-2 hover:underline">Edit Category</summary>
              <div className="mt-3 grid gap-3"><PhotoUpload kind="category" id={c.id} current={c.imageUrl} crop={cropShape((st as unknown as Record<string, unknown>).catalogPhotoCrop)} /><CategoryForm c={c} /></div>
            </details>
            <div className="mt-4 divide-y divide-line">
              {items.map((p) => (
                <div key={p.id} className="flex items-start gap-2 py-3" data-item-row>
                <details className="min-w-0 flex-1">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3">
                    {balloons ? (
                      // Hotline item 47 (Dec 2, 2026): the key the phone really uses (Phone settings order); a balloon
                      // turned off there, or not active, is not read on the phone
                      ((slot) =>
                        slot && !slot.off ? (
                          <span className="grid h-7 min-w-7 place-items-center rounded-lg bg-navy px-1 text-sm font-black text-white" title={`Phone key ${slot.key} on the jumping balloons menu${slot.number ? ` (item ${slot.number})` : ""}`} data-balloon-key>{slot.key}</span>
                        ) : slot ? (
                          <a href="/admin/phone/settings" className="rounded-lg bg-[#FFF4D6] px-2 py-1 text-xs font-bold text-[#8A5A00]" title={`Key ${slot.key} is turned off on Phone settings, so callers don't hear it.`} data-balloon-off>Off on the Phone</a>
                        ) : (
                          <span className="grid h-7 w-7 place-items-center rounded-lg bg-navy text-sm font-black text-white" title="Not active, so not on the phone">–</span>
                        ))(slots.find((x) => x.productId === p.id))
                    ) : (
                      <span className="grid h-7 w-7 place-items-center rounded-lg bg-navy text-sm font-black text-white" title="Phone key in this category">{p.active ? items.filter((x) => x.active).indexOf(p) + 1 : "–"}</span>
                    )}
                    <span className={`flex-1 font-bold ${p.active ? "" : "text-muted line-through"}`}>{p.name}</span>
                    <span className="text-sm text-muted">{p.quantity} owned</span>
                    <span className="font-bold">{formatMoney(p.priceCents)}</span>
                    <span className="text-sm font-bold text-navy underline-offset-2 hover:underline">Edit</span>
                  </summary>
                  <div className="mt-3 grid gap-3 rounded-xl bg-bg p-4">
                    <PhotoUpload kind="product" id={p.id} current={p.imageUrl} crop={cropShape((st as unknown as Record<string, unknown>).catalogPhotoCrop)} />
                    <ProductForm p={p} categories={cats} menu={menu} draftsOn={draftsOn} detailFields={detailFieldsOf(p.categoryId)} taxCategories={taxCats} detailsPublicOn={detailsPublicOn} />
                  </div>
                  {((d) =>
                    d && (
                      <div className="mt-2 rounded-xl border border-[#E8C76A] bg-[#FFF8E1] p-3 text-sm" data-catalog-draft={d.id}>
                        <p className="font-bold">Draft Waiting (Not Live Yet)</p>
                        <ul className="mt-1 space-y-0.5">
                          {drMod.draftChanges(p, d.fields as Record<string, unknown>, catName).map((c) => <li key={c.field}><b>{c.field}:</b> {c.live || "empty"} → {c.draft || "empty"}</li>)}
                        </ul>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <form action={publishDraftAction}><input type="hidden" name="draftId" value={d.id} /><ConfirmSubmit message={`Publish the draft of "${p.name}"? The changes go live on the website and the phone.`} className="btn-dark px-3 py-1 text-sm">Publish Draft</ConfirmSubmit></form>
                          <form action={discardDraftAction}><input type="hidden" name="draftId" value={d.id} /><ConfirmSubmit message={`Discard the draft of "${p.name}"? The live item stays as it is.`} className="btn-ghost px-3 py-1 text-sm">Discard Draft</ConfirmSubmit></form>
                        </div>
                      </div>
                    ))(draftsOn && p ? drafts.get(p.id) : undefined)}
                </details>
                {/* Every item, on its own row (Abraham, Nov 17, 2026): Put in Garbage without opening Edit */}
                <form action={trashProductAction} data-trash-item>
                  <input type="hidden" name="id" value={p.id} />
                  <ConfirmSubmit message={`Put "${p.name}" in Garbage? It comes off the catalog list, the website and the phone menu. You can restore it from Garbage.`} className="btn-ghost px-3 py-1 text-sm text-coral">Put in Garbage</ConfirmSubmit>
                </form>
                </div>
              ))}
              {items.length === 0 && <p className="py-3 text-muted">No items yet.</p>}
            </div>
            {isAddons(c) && items.length > 0 && <LaserAddonsBlock items={items} />}
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-bold text-coral">+ Add Item to {c.name}</summary>
              <div className="mt-3 rounded-xl bg-bg p-4"><ProductForm categories={cats} categoryId={c.id} /></div>
            </details>
          </section>
        );
      })}

      {prods.some((p) => p.trashedAt) && (
        <section className="card mb-5 p-5" data-garbage>
          <h2 className="mb-1 text-xl font-black">Garbage</h2>
          <p className="mb-3 text-sm text-muted">Items here are off the catalog list, the website and the phone menu. Orders that already have them are not changed.</p>
          <ul className="divide-y divide-line">
            {prods.filter((p) => p.trashedAt).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span><b>{p.name}</b> <span className="text-sm text-muted">({cats.find((c) => c.id === p.categoryId)?.name ?? "No category"}, {formatMoney(p.priceCents)})</span></span>
                <form action={trashProductAction}>
                  <input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="restore" value="1" />
                  <button className="btn-ghost">Restore</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* New plan WF-6-1 (Website-First p.7, Dec 3, 2026): price history; scheduled prices while the switch is on */}
      <details className="card mb-6 p-5" data-price-history>
        <summary className="cursor-pointer text-xl font-black">Price History{schedOn ? " and Scheduled Prices" : ""}</summary>
        <p className="mt-1 text-sm text-muted">Every price change is kept with the day it started. Booked orders always keep the prices they were booked at.</p>
        {schedOn && (
          <div className="mt-3" data-scheduled-prices>
            <h3 className="font-bold">Scheduled Prices</h3>
            {upcoming.length === 0 && <p className="text-sm text-muted">None.</p>}
            <ul className="space-y-1 text-sm">
              {upcoming.map((u) => (
                <li key={u.id} className="flex flex-wrap items-center gap-2" data-scheduled-price={u.id}>
                  <span><b>{u.name}</b>: {formatMoney(u.priceCents)} from {dualDate(u.effectiveFrom, "short")} · {u.reason}</span>
                  <form action={cancelScheduledPriceAction}><input type="hidden" name="scheduleId" value={u.id} /><button className="btn-ghost text-xs">Cancel</button></form>
                </li>
              ))}
            </ul>
            <form action={schedulePriceAction} className="mt-3 grid gap-3 sm:grid-cols-4" data-schedule-price-form>
              <label className="block sm:col-span-2"><span className="label">Item</span><select name="productId" required className="input">{prods.filter((p) => !p.trashedAt).map((p) => <option key={p.id} value={p.id}>{p.name} ({formatMoney(p.priceCents)})</option>)}</select></label>
              <label className="block"><span className="label">New Price</span><input name="price" inputMode="decimal" required className="input" placeholder="250.00" /></label>
              <label className="block"><span className="label">Starts On</span><input name="effectiveFrom" type="date" required className="input" /></label>
              <label className="block sm:col-span-3"><span className="label">Reason</span><input name="reason" required className="input" placeholder="New season prices" /></label>
              <button className="btn-dark self-end sm:w-fit">Schedule Price</button>
            </form>
            {bulkOn && (
              <div className="mt-5 border-t border-line pt-4" data-bulk-price>
                <h3 className="font-bold">Change Many Prices at Once</h3>
                <form method="get" action="/admin/catalog" className="mt-2 grid gap-3 sm:grid-cols-4">
                  <label className="block sm:col-span-2"><span className="label">Items</span><select name="bpCat" defaultValue={String(bulkIn.categoryId)} className="input"><option value="0">Every Item</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
                  <label className="block"><span className="label">Change By</span><select name="bpMode" defaultValue={bulkIn.mode} className="input"><option value="percent">Percent</option><option value="amount">Dollars</option></select></label>
                  <label className="block"><span className="label">How Much (Minus to Lower)</span><input name="bpValue" inputMode="decimal" required className="input" defaultValue={sp.bpValue ?? ""} placeholder="10" /></label>
                  <label className="block"><span className="label">Starts On</span><input name="bpFrom" type="date" required className="input" defaultValue={bulkIn.effectiveFrom} /></label>
                  <label className="block sm:col-span-2"><span className="label">Reason</span><input name="bpReason" required className="input" defaultValue={bulkIn.reason} placeholder="New season prices" /></label>
                  <button className="btn-ghost self-end sm:w-fit">Show the New Prices</button>
                </form>
                {bulkProblem && <p className="mt-2 text-sm font-bold text-coral-dark" role="alert">{bulkProblem}</p>}
                {bulkAsked && !bulkProblem && (
                  <div className="mt-3" data-bulk-preview>
                    {bulkRows.length === 0 ? <p className="text-sm text-muted">No price would change.</p> : (
                      <>
                        <ul className="space-y-1 text-sm">{bulkRows.map((r) => <li key={r.productId}><b>{r.name}</b>: {formatMoney(r.fromCents)} → {formatMoney(r.toCents)} from {dualDate(bulkIn.effectiveFrom, "short")}</li>)}</ul>
                        <form action={scheduleBulkPriceAction} className="mt-2">
                          <input type="hidden" name="categoryId" value={bulkIn.categoryId} /><input type="hidden" name="mode" value={bulkIn.mode} /><input type="hidden" name="value" value={String(bulkIn.value)} /><input type="hidden" name="effectiveFrom" value={bulkIn.effectiveFrom} /><input type="hidden" name="reason" value={bulkIn.reason} />
                          <button className="btn-dark">Schedule These {bulkRows.length} Prices</button>
                        </form>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {priceLog.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm" data-price-log>
            {priceLog.map((r) => <li key={r.id}>{dualDate(r.effectiveFrom, "short")}: <b>{r.name}</b> {formatMoney(r.priceCents)}{r.reason ? ` · ${r.reason}` : ""}</li>)}
          </ul>
        )}
      </details>

      {historyOn && (
        <details className="card mb-6 p-5" data-catalog-history>
          <summary className="cursor-pointer text-xl font-black">Change History</summary>
          <p className="mt-1 text-sm text-muted">The last 40 changes to items and categories, with who and when. Put Back returns the price, units owned, on or off, or list order to what it was before that change. Names, categories and phone keys are changed with Edit.</p>
          {changes.length === 0 && <p className="mt-2 text-sm text-muted">No changes yet.</p>}
          <ul className="mt-3 divide-y divide-line text-sm">
            {changes.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-catalog-change={c.id}>
                <span>
                  <b>{c.name}</b> · {c.at.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}{c.userName ? ` · ${c.userName}` : ""}
                  {c.action === "catalog.change_restored" && " · put back"}
                  <br />
                  {Object.keys(c.before).map((k) => <span key={k} className="mr-3">{chMod.FIELD_LABEL[k] ?? k}: {chMod.showValue(k, c.before[k])} → {chMod.showValue(k, c.after[k])}</span>)}
                </span>
                {c.restorable.length > 0 && (
                  <form action={restoreCatalogChangeAction}>
                    <input type="hidden" name="changeId" value={c.id} />
                    <ConfirmSubmit message={`Put back ${c.restorable.map((k) => chMod.FIELD_LABEL[k] ?? k).join(", ")} on "${c.name}" to what it was before this change?`} className="btn-ghost px-3 py-1 text-sm">Put Back</ConfirmSubmit>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      <section className="card p-5">
        <h2 className="mb-3 text-xl font-black">+ Add a New Category</h2>
        <CategoryForm />
      </section>
    </div>
  );
}
