"use server";

import { isDbId } from "@/lib/db-id";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, gt, ne } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { parseMoneyToCents } from "@/lib/money";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
/** Extra check HQ9: a whole sort number (a decimal or text used to crash the save). */
const wholeSort = (fd: FormData) => {
  const n = Number(fd.get("sortOrder") || 0);
  return Number.isInteger(n) && Math.abs(n) < 1_000_000 ? n : 0;
};
const isUniqueViolation = (e: unknown) => {
  const x = e as { code?: string; cause?: { code?: string } };
  return (x.code ?? x.cause?.code) === "23505";
};

function done(msg: string, isError = false): never {
  revalidatePath("/admin", "layout");
  revalidatePath("/");
  redirect(`/admin/catalog?${isError ? "error" : "ok"}=${encodeURIComponent(msg)}`);
}

/** Deep check Dec 2 item 21: words the phone speaks are checked for contractions (tick = an approved exception). */
async function spokenWordsCheck(fd: FormData, texts: string[], entityType: string, id: number) {
  const { contractionGate } = await import("@/lib/no-contractions");
  const owner = await requireOwner("/admin/catalog");
  const refused = await contractionGate(texts, { exception: fd.get("allowContraction") === "on", userId: owner.userId ?? null, entityType, entityId: String(id || "new") });
  if (refused) done(refused, true);
}

export async function saveCategoryAction(fd: FormData) {
  const me = await requireOwner("/admin/catalog");
  const id = Number(fd.get("id") || 0);
  const name = s(fd, "name");
  if (!name) done("Category name is required", true);
  const digitRaw = s(fd, "ivrDigit");
  const ivrDigit = digitRaw ? Number(digitRaw) : null;
  if (ivrDigit !== null && !(Number.isInteger(ivrDigit) && ivrDigit >= 1 && ivrDigit <= 7)) done("Phone key must be 1-7 (8 = schools, corporate events and organizations, 9 = cart, 0 = operator)", true); // Phone Line, Dec 2, 2026: the menu reads categories on keys 1 to 7 only // HQ9: whole numbers only
  if (ivrDigit !== null) {
    const clash = await db
      .select()
      .from(schema.categories)
      .where(id ? and(eq(schema.categories.ivrDigit, ivrDigit), ne(schema.categories.id, id)) : eq(schema.categories.ivrDigit, ivrDigit));
    if (clash.length) done(`Phone key ${ivrDigit} is already used by "${clash[0].name}"`, true);
  }
  // deep check A-13 (Dec 3, 2026): a name that changes which price rules the category gets needs a tick first
  {
    const { categoryRuleKind, RULE_KIND_LABEL } = await import("@/lib/orders");
    const [was] = id ? await db.select({ name: schema.categories.name }).from(schema.categories).where(eq(schema.categories.id, id)).limit(1) : [];
    const before = was ? categoryRuleKind(was.name) : "other";
    const after = categoryRuleKind(name);
    if (before !== after && fd.get("ruleKindOk") !== "on")
      done(`Not saved. With this name the category gets ${RULE_KIND_LABEL[after]} instead of ${RULE_KIND_LABEL[before]}, because prices and the phone find them by the words "laser" and "paddle" in the name. To save it anyway, tick the box under the name and save again.`, true);
  }
  const values = {
    name,
    spokenName: s(fd, "spokenName") || name.replace(/&/g, "and"),
    description: s(fd, "description"),
    // The old category emoji field is no longer shown or edited (no emoji, Abraham); the stored value is kept
    // The photo is set by Upload photo (never by saving this form, so a new upload is not overwritten)
    ivrDigit,
    sortOrder: wholeSort(fd),
    active: fd.get("active") === "on",
  };
  await spokenWordsCheck(fd, [values.spokenName], "category", id);
  // Extra check HQ7 (Nov 27, 2026): two saves at once with the same phone key: the second gets the usual message, not
  // an error page; a double "Add category" doesn't make the category twice
  // New plan WF-14 (Dec 3, 2026): category changes go in the activity log with the old and new values
  const [catWas] = id ? await db.select({ name: schema.categories.name, ivrDigit: schema.categories.ivrDigit, active: schema.categories.active, sortOrder: schema.categories.sortOrder }).from(schema.categories).where(eq(schema.categories.id, id)).limit(1) : [];
  try {
    if (id) {
      await db.update(schema.categories).set(values).where(eq(schema.categories.id, id));
      const ck = (["name", "ivrDigit", "active", "sortOrder"] as const).filter((k) => catWas && catWas[k] !== values[k]);
      if (catWas && ck.length) await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "catalog.category_changed", entityType: "category", entityId: String(id), before: Object.fromEntries(ck.map((k) => [k, catWas[k]])), after: Object.fromEntries(ck.map((k) => [k, values[k]])) });
    }
    else {
      const [same] = await db.select({ id: schema.categories.id }).from(schema.categories).where(and(eq(schema.categories.name, name), gt(schema.categories.createdAt, new Date(Date.now() - 15_000)))).limit(1);
      if (same) done("Category added");
      await db.insert(schema.categories).values(values);
    }
  } catch (e) {
    if (isUniqueViolation(e)) done(`Phone key ${ivrDigit} is already used by another category`, true);
    throw e;
  }
  done(id ? "Category saved" : "Category added");
}

export async function saveProductAction(fd: FormData) {
  const me = await requireOwner("/admin/catalog");
  const id = Number(fd.get("id") || 0);
  const name = s(fd, "name");
  const priceCents = parseMoneyToCents(s(fd, "price"));
  const quantity = Number(fd.get("quantity"));
  const categoryId = Number(fd.get("categoryId"));
  if (!name || priceCents === null || !Number.isInteger(quantity) || quantity < 0 || !categoryId) {
    done("Name, category, price and units owned are required", true);
  }
  // Extra check HQ9: a price the database can hold (cents in a whole 32-bit number)
  if (priceCents! < 0 || priceCents! > 100_000_000) done("That price is too big. Check the amount.", true);
  const values = {
    name,
    categoryId,
    priceCents: priceCents!,
    quantity,
    description: s(fd, "description"),
    spokenDescription: s(fd, "spokenDescription"),
    dimensions: s(fd, "dimensions").slice(0, 120),
    sortOrder: wholeSort(fd),
    sizeOrder: (() => {
      const n = Number(fd.get("sizeOrder"));
      return String(fd.get("sizeOrder") ?? "").trim() && Number.isInteger(n) && n >= 1 && n <= 99 ? n : null;
    })(),
    active: fd.get("active") === "on",
    // Item 41 (Abraham, Dec 2, 2026): items that share one unit, chosen in Admin (blank = its own stock, as before)
    ...(fd.has("stockGroup") ? { stockGroup: s(fd, "stockGroup").replace(/\s+/g, " ").slice(0, 40) || null } : {}),
  };
  await spokenWordsCheck(fd, [name, values.spokenDescription], "product", id);
  const [was] = id ? await db.select({ name: schema.products.name, priceCents: schema.products.priceCents, quantity: schema.products.quantity, active: schema.products.active, sizeOrder: schema.products.sizeOrder, categoryId: schema.products.categoryId, stockGroup: schema.products.stockGroup }).from(schema.products).where(eq(schema.products.id, id)) : [];
  // deep check A-01 (Dec 3, 2026): a new item or a changed price needs the Change Prices tick (Staff > Roles)
  if (!was || was.priceCents !== priceCents) {
    const noPrices = await (await import("@/lib/staff-perms")).actionRefusal(me, "action:prices");
    if (noPrices) done(noPrices, true);
  }
  // S22 (Nov 29, 2026): the jumping balloons phone menu finds each balloon by its name (each key has its own
  // recordings). Renaming a balloon that is on the phone menu takes it off the menu, so it needs a tick first.
  {
    const { balloonEntry } = await import("@/lib/ivr/balloon-menu");
    const before = was ? balloonEntry(was.name) : null;
    if (before && balloonEntry(name)?.key !== before.key && fd.get("phoneMenuOk") !== "on")
      done(`Not saved. "${was!.name}" is key ${before.key} on the phone's jumping balloons menu, which finds it by this name. With the new name, callers can't book it by phone. To rename it anyway, tick the box under the name and save again.`, true);
  }
  if (id) await db.update(schema.products).set(values).where(eq(schema.products.id, id));
  else {
    // Extra check HQ7: a double "Add item" adds it once (a second identical item would shift every later phone key)
    const [same] = await db.select({ id: schema.products.id }).from(schema.products).where(and(eq(schema.products.name, name), eq(schema.products.categoryId, categoryId), gt(schema.products.createdAt, new Date(Date.now() - 15_000)))).limit(1);
    if (same) done("Item added");
    const [made] = await db.insert(schema.products).values(values).returning({ id: schema.products.id });
    await (await import("@/lib/product-prices")).recordPriceChange(made.id, values.priceCents, me.userId ?? null).catch((e) => console.error("[price history]", e)); // WF-6-1
    await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "catalog.item_added", entityType: "product", entityId: String(made.id), after: { name, priceCents: values.priceCents, quantity, categoryId, active: values.active } });
  }
  // New plan WF-14 (Website-First p.9: the audit log covers pricing changes and inventory adjustments, Dec 3, 2026):
  // a changed price, units owned, category, name or on/off is recorded with the old and new value, who and when
  if (was) {
    const keys = ["name", "priceCents", "quantity", "categoryId", "active"] as const;
    const changed = keys.filter((k) => was[k] !== values[k]);
    if (changed.length)
      await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: changed.includes("priceCents") ? "catalog.price_changed" : "catalog.item_changed", entityType: "product", entityId: String(id), before: Object.fromEntries(changed.map((k) => [k, was[k]])), after: Object.fromEntries(changed.map((k) => [k, values[k]])) });
  }
  // New plan WF-5-13..16 / WF-12-2: the equipment details (only while equipmentDetailsOn is on and the form had the box)
  if (id && fd.get("detailsBox") === "1") {
    const { getSettings } = await import("@/lib/settings");
    const st = (await getSettings()) as unknown as Record<string, unknown>;
    const idm = await import("@/lib/equipment-details");
    if (idm.equipmentDetailsOn(st)) {
      const [cat] = await db.select({ name: schema.categories.name }).from(schema.categories).where(eq(schema.categories.id, categoryId)).limit(1);
      const fields = idm.fieldsFor(cat?.name ?? "", st.equipmentDetailFields);
      const [cur] = await db.select({ details: schema.products.details }).from(schema.products).where(eq(schema.products.id, id)).limit(1);
      const old = (cur?.details ?? {}) as Record<string, string>;
      // names taken off the list keep their saved value (only the category's fields are changed here)
      const next = { ...Object.fromEntries(Object.entries(old).filter(([k]) => !fields.includes(k))), ...idm.detailsFromForm(fd, fields) };
      const sorted = (a: Record<string, string>) => JSON.stringify(Object.entries(a).sort(([x], [y]) => x.localeCompare(y))); // jsonb keeps its own key order
      if (sorted(old) !== sorted(next)) {
        await db.update(schema.products).set({ details: next }).where(eq(schema.products.id, id));
        await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "catalog.details_changed", entityType: "product", entityId: String(id), before: old, after: next });
      }
      // New plan WF-26 (migration 0176): which details show on the website (only while equipmentDetailsPublicOn is on and
      // the form had the ticks); every detail not ticked stays internal
      const pubMod = await import("@/lib/equipment-details-public");
      if (pubMod.equipmentDetailsPublicOn(st) && fd.get("detailsPublicBox") === "1") {
        const [p0] = await db.select({ pub: schema.products.detailsPublic }).from(schema.products).where(eq(schema.products.id, id)).limit(1);
        const oldPub = Array.isArray(p0?.pub) ? p0.pub : [];
        const nextPub = [...oldPub.filter((f) => !fields.includes(f)), ...pubMod.publicFieldsFromForm(fd, fields)];
        if (JSON.stringify([...oldPub].sort()) !== JSON.stringify([...nextPub].sort())) {
          await db.update(schema.products).set({ detailsPublic: nextPub }).where(eq(schema.products.id, id));
          await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "catalog.details_public_changed", entityType: "product", entityId: String(id), before: { public: oldPub }, after: { public: nextPub } });
        }
      }
    }
  }
  // New plan WF-34: the item's tax category (only while taxCategoriesOn is on and the form had the box), kept in its
  // staff-only details; the change is recorded with the old and new category
  if (id && fd.get("taxBox") === "1") {
    const { getSettings } = await import("@/lib/settings");
    const st = (await getSettings()) as unknown as Record<string, unknown>;
    const tc = await import("@/lib/tax-categories");
    if (tc.taxCategoriesOn(st)) {
      const [cur] = await db.select({ details: schema.products.details }).from(schema.products).where(eq(schema.products.id, id)).limit(1);
      const old = (cur?.details ?? {}) as Record<string, string>;
      const next = tc.withTaxCategory(old, String(fd.get("taxCategory") ?? ""), st);
      if (tc.itemTaxCategory(old) !== tc.itemTaxCategory(next)) {
        await db.update(schema.products).set({ details: next }).where(eq(schema.products.id, id));
        await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "catalog.tax_category_changed", entityType: "product", entityId: String(id), before: { taxCategory: tc.itemTaxCategory(old) }, after: { taxCategory: tc.itemTaxCategory(next) } });
      }
    }
  }
  // New plan WF-6-1: the price history keeps every price change (audit only)
  if (was && was.priceCents !== values.priceCents) await (await import("@/lib/product-prices")).recordPriceChange(id, values.priceCents, me.userId ?? null).catch((e) => console.error("[price history]", e));
  // Extra check HQ2 (Nov 27, 2026): an item with equipment units takes its stock from its Available units, never from
  // the "Units owned" box (a page opened before a unit was marked Damaged would make it bookable again)
  if (id) await (await import("@/lib/units")).syncQuantity(id);
  if (was && "stockGroup" in values && (was.stockGroup ?? null) !== (values.stockGroup ?? null))
    await db.insert(schema.auditLog).values({ userId: (await requireOwner("/admin/catalog")).userId ?? null, action: "catalog.stock_group_changed", entityType: "product", entityId: String(id), before: { stockGroup: was.stockGroup }, after: { stockGroup: values.stockGroup ?? null } });
  // A price spoken inside recordings (ocean balls, Nov 27, 2026): changed = those recordings are flagged
  if (was && was.priceCents !== values.priceCents) {
    const [cat] = await db.select({ name: schema.categories.name }).from(schema.categories).where(eq(schema.categories.id, values.categoryId));
    if (cat) await (await import("@/lib/recording-flags")).linkedValueChanged(`product:${cat.name}:${values.sizeOrder ?? was.sizeOrder ?? ""}`, was.priceCents, values.priceCents);
  }
  done(id ? "Item saved" : "Item added");
}

/**
 * A real photo upload for an item or a category (Abraham, Nov 17, 2026): JPEG, PNG or WebP up to 4 MB (the browser
 * shrinks big phone photos first), kept in Cloudflare R2 and shown on the website through /api/catalog-photo/.
 */
export async function uploadCatalogPhotoAction(fd: FormData): Promise<{ ok: boolean; message: string }> {
  await requireOwner("/admin/catalog");
  const k = String(fd.get("kind"));
  const kind = k === "category" ? "categories" : k === "text" ? "text" : "products";
  const id = Number(fd.get("id"));
  const file = fd.get("photo") as File | null;
  if (!id || !file || typeof file === "string") return { ok: false, message: "Choose a photo first." };
  if (!(await import("@/lib/db-id")).isDbId(id)) return { ok: false, message: "That item was not found. Reload the page and try again." }; // re-check Nov 28
  // Deep check B6: checked before anything is stored, so a refused picture never takes up storage
  if (kind === "text" && id !== 1 && id !== 2) return { ok: false, message: "Choose picture 1 or picture 2." };
  // Deep check 06:00 M69 (B6 leftover): the item or category must exist before its photo is stored
  if (kind !== "text") {
    const table = kind === "categories" ? schema.categories : schema.products;
    const [found] = await db.select({ id: table.id }).from(table).where(eq(table.id, id)).limit(1);
    if (!found) return { ok: false, message: "That item was not found. Reload the page and try again." };
  }
  let data = new Uint8Array(await file.arrayBuffer());
  const { photoKind } = await import("@/lib/delivery-photos");
  const { PHOTO_MAX_BYTES, r2Put } = await import("@/lib/r2");
  let type = photoKind(data.subarray(0, 16));
  if (!type) return { ok: false, message: "That file isn't a photo. Use a JPG, PNG or WebP picture." };
  if (data.length > PHOTO_MAX_BYTES) return { ok: false, message: "Keep the photo under 4 MB." };
  // Coverage A219 (switch catalogPhotoBgRemoveOn, Off; a paid service): the photo without its background, else the original
  let bgNote = "";
  if (kind !== "text") {
    const bg = await import("@/lib/photo-bg-remove");
    if (bg.bgRemoveReady((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>)) {
      const cut = await bg.removeBackground(data, type, { maxBytes: PHOTO_MAX_BYTES });
      if (cut) {
        data = new Uint8Array(cut.data);
        type = cut.type;
      } else bgNote = " The background could not be removed, so the photo was kept as it was.";
    }
  }
  const { randomUUID } = await import("node:crypto");
  const key = `catalog/${kind}/${id}-${randomUUID()}.${type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg"}`;
  try {
    await r2Put(key, data, type);
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  const imageUrl = `/api/catalog-photo/${key}`;
  // OT-11: the photo being replaced is logged, so the Storage dry-run list can show it later (nothing is deleted)
  {
    const { logReplacedPhoto } = await import("@/lib/storage-cleanup");
    let old: string | null = null;
    if (kind === "text") old = String((await (await import("@/lib/settings")).getSettings())[id === 1 ? "catalogTextPicture1" : "catalogTextPicture2"] ?? "") || null;
    else {
      const table = kind === "categories" ? schema.categories : schema.products;
      old = (await db.select({ u: table.imageUrl }).from(table).where(eq(table.id, id)).limit(1))[0]?.u ?? null;
    }
    await logReplacedPhoto(old, `${kind}:${id}`).catch(() => undefined);
  }
  if (kind === "text") {
    // Catalog by text, picture 1 or 2 (Abraham, Nov 17, 2026; checked above)
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting(id === 1 ? "catalogTextPicture1" : "catalogTextPicture2", imageUrl);
  } else if (kind === "categories") await db.update(schema.categories).set({ imageUrl }).where(eq(schema.categories.id, id));
  else await db.update(schema.products).set({ imageUrl }).where(eq(schema.products.id, id));
  revalidatePath("/admin", "layout");
  revalidatePath("/");
  // Deep check W-16 (Dec 2, 2026): a big photo slows the website on phones; saved, with a warning to use a smaller one
  if (data.length > PHOTO_WARN_BYTES) return { ok: true, message: `Photo saved. It is ${(data.length / 1_048_576).toFixed(1)} MB, over 1 MB, so it may load slowly on phones. A smaller photo (under 1 MB) loads faster.${bgNote}` };
  return { ok: true, message: `Photo saved.${bgNote}` };
}

/** Deep check W-16: photos over this size are saved with a warning (1 MB). */
const PHOTO_WARN_BYTES = 1_048_576;

/** Owner only: put an item in Garbage (off the catalog list, website and phone menu) or restore it. Audited. */
export async function trashProductAction(fd: FormData) {
  const owner = await requireOwner("/admin/catalog");
  const id = Number(fd.get("id"));
  const restore = fd.get("restore") === "1";
  if (!isDbId(id)) done("Item not found", true); // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  await db.update(schema.products).set(restore ? { trashedAt: null, active: true } : { trashedAt: new Date(), active: false }).where(eq(schema.products.id, id));
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: restore ? "catalog.item_restored" : "catalog.item_to_garbage", entityType: "product", entityId: String(id) });
  done(restore ? "Item restored: it's back on the catalog list, website and phone menu." : "Item moved to Garbage. You can restore it from the Garbage list.");
}



/**
 * New plan item 52 (Abraham, Dec 2, 2026): laser tag add-ons. "Only with a maze" On/Off and each add-on's price with
 * a maze and without one (dollars; blank = as before). Owner only; one wrong price saves nothing; logged in Activity.
 */
export async function saveLaserAddonsAction(fd: FormData) {
  const owner = await requireOwner("/admin/catalog");
  const { getSettings, saveSetting } = await import("@/lib/settings");
  const { pageSaveTag } = await import("@/lib/page-undo");
  const { parseAddonRules } = await import("@/lib/laser-addon-rules");
  const cur = await getSettings();
  const ids = fd.getAll("addonId").map(String).filter((x) => /^\d+$/.test(x));
  const bad: string[] = [];
  const rules: Record<string, { withMaze?: number; noMaze?: number }> = {};
  const money = (raw: string, label: string) => {
    const t = raw.replace(/[$,\s]/g, "");
    if (t === "") return undefined;
    if (/^\d+(\.\d{1,2})?$/.test(t) && Number(t) <= 10000) return Math.round(Number(t) * 100);
    bad.push(`${label}: ${raw} (a dollar amount like 37.50)`);
    return undefined;
  };
  for (const id of ids) {
    const name = s(fd, `name_${id}`) || `Item ${id}`;
    const withMaze = money(s(fd, `withMaze_${id}`), `${name} with a maze`);
    const noMaze = money(s(fd, `noMaze_${id}`), `${name} without a maze`);
    if (withMaze !== undefined || noMaze !== undefined) rules[id] = { ...(withMaze !== undefined ? { withMaze } : {}), ...(noMaze !== undefined ? { noMaze } : {}) };
  }
  if (bad.length) done(`Not saved: ${bad.join("; ")}. Nothing was changed.`, true);
  const mazeOnly = fd.get("laserAddonsMazeOnly") === "on";
  const tag = pageSaveTag("Catalog laser add-ons");
  const before = { laserAddonsMazeOnly: cur.laserAddonsMazeOnly, rules: parseAddonRules(cur.laserAddonPriceRules) };
  await saveSetting("laserAddonsMazeOnly" as never, mazeOnly as never, owner.userId, tag);
  await saveSetting("laserAddonPriceRules" as never, (Object.keys(rules).length ? JSON.stringify(rules) : "") as never, owner.userId, tag);
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.laser_addons", entityType: "settings", entityId: "laser_addons", before, after: { laserAddonsMazeOnly: mazeOnly, rules } });
  done("Laser tag add-on prices saved. They apply to new bookings.");
}

/** Item 52: undo the last change to the laser tag add-on settings (rule R6). */
export async function undoLaserAddonsAction() {
  const owner = await requireOwner("/admin/catalog");
  const { undoLastPageChange, UndoError } = await import("@/lib/page-undo");
  let keys: string[] = [];
  try {
    keys = await undoLastPageChange(["laserAddonsMazeOnly", "laserAddonPriceRules"], owner.userId);
  } catch (e) {
    if (e instanceof UndoError) done(e.message, true);
    throw e;
  }
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.laser_addons_undo", entityType: "settings", entityId: "laser_addons", before: null, after: { undone: keys } });
  done("The last change to the laser tag add-ons was undone. Press again to step back one more.");
}

/** New plan WF-6-1: a price that starts on a later day (Owner; only while "Scheduled price changes" is on). */
export async function schedulePriceAction(fd: FormData) {
  const me = await requireOwner("/admin/catalog");
  const dollars = Number(String(fd.get("price") ?? "").replace(/[$,\s]/g, ""));
  const { schedulePrice } = await import("@/lib/product-prices");
  const r = await schedulePrice(
    { productId: Number(fd.get("productId")), priceCents: String(fd.get("price") ?? "").trim() && Number.isFinite(dollars) ? Math.round(dollars * 100) : -1, effectiveFrom: String(fd.get("effectiveFrom") ?? ""), reason: String(fd.get("reason") ?? "") },
    me.userId ?? null,
  );
  done(r.ok ? "New price scheduled" : r.message, !r.ok);
}

export async function cancelScheduledPriceAction(fd: FormData) {
  const me = await requireOwner("/admin/catalog");
  // record: cancelScheduledPrice writes the auditLog row "catalog.price_schedule_cancelled"
  const ok = await (await import("@/lib/product-prices")).cancelScheduledPrice(Number(fd.get("scheduleId")), me.userId ?? null);
  done(ok ? "Scheduled price cancelled" : "That price was already applied or cancelled", !ok);
}

// New plan WF-3.3-4 (Dec 3, 2026): put back one logged Catalog change (Owner only, while catalogHistoryOn is on). A
// price needs the Change Prices tick, as on Edit.
export async function restoreCatalogChangeAction(fd: FormData) {
  const me = await requireOwner("/admin/catalog");
  const { getSettings } = await import("@/lib/settings");
  const ch = await import("@/lib/catalog-history");
  if (!ch.catalogHistoryOn((await getSettings()) as unknown as Record<string, unknown>)) done("Catalog change history is turned off in Settings.", true);
  const auditId = Number(fd.get("changeId"));
  if (!isDbId(auditId)) done("That change is not on the list.", true);
  const [row] = await db.select({ before: schema.auditLog.before }).from(schema.auditLog).where(eq(schema.auditLog.id, auditId)).limit(1);
  if (row && row.before && typeof row.before === "object" && "priceCents" in (row.before as object)) {
    const noPrices = await (await import("@/lib/staff-perms")).actionRefusal(me, "action:prices");
    if (noPrices) done(noPrices, true);
  }
  let msg = "";
  try {
    const r = await ch.restoreCatalogChange(auditId, me.userId ?? null);
    msg = `Put back on ${r.name}: ${r.fields.join(", ")}.`;
  } catch (e) {
    if (e instanceof ch.HistoryError) done(`Not put back: ${e.message}`, true);
    throw e;
  }
  done(msg);
}

// New plan WF-3.3-2 (Dec 3, 2026): Save as Draft, Publish Draft and Discard Draft for a live item (Owner only, while
// catalogDraftsOn is on). Publishing runs the same Save Item checks; a refused save keeps the draft open.
async function draftsGate() {
  const me = await requireOwner("/admin/catalog");
  const { getSettings } = await import("@/lib/settings");
  const lib = await import("@/lib/catalog-drafts");
  if (!lib.catalogDraftsOn((await getSettings()) as unknown as Record<string, unknown>)) done("Catalog drafts are turned off in Settings.", true);
  return { me, lib };
}

export async function saveProductDraftAction(fd: FormData) {
  const { me, lib } = await draftsGate();
  const id = Number(fd.get("id"));
  if (!isDbId(id)) done("Item not found", true);
  try {
    await lib.saveDraft(id, lib.draftFields(fd), me.userId ?? null);
  } catch (e) {
    if (e instanceof lib.DraftError) done(`Draft not saved: ${e.message}`, true);
    throw e;
  }
  done(`Draft saved for "${s(fd, "name")}". The live item is not changed until you publish it.`);
}

export async function publishDraftAction(fd: FormData) {
  const { me, lib } = await draftsGate();
  const draftId = Number(fd.get("draftId"));
  if (!isDbId(draftId)) done("That draft is not on the list.", true);
  const [d] = await db.select().from(schema.catalogDrafts).where(eq(schema.catalogDrafts.id, draftId)).limit(1);
  if (!d || d.publishedAt || d.discardedAt) done("That draft was already published or discarded.", true);
  // audit: an item put in Garbage after its draft was saved is not changed by the draft
  const [item] = await db.select().from(schema.products).where(eq(schema.products.id, d!.productId)).limit(1);
  if (!item || item.trashedAt) done("That item is in Garbage. Restore it first, or discard the draft.", true);
  // audit: a later change to the live item is never undone by an older draft
  const since = lib.changedSince(d!.fields as Record<string, unknown>, item!);
  if (since.length) done(`Not published: ${since.join(", ")} changed on the live item after this draft was saved. Open the item, check it, and save the draft again.`, true);
  try {
    await saveProductAction(lib.draftForm(d!.productId, d!.fields as Record<string, unknown>));
  } catch (e) {
    // Save Item ends with a redirect: "ok=" means it went live, "error=" means it was refused (the draft stays open)
    const x = e as { message?: unknown; digest?: unknown };
    if (`${String(x.message ?? "")} ${String(x.digest ?? "")}`.includes("?ok=")) await lib.closeDraft(draftId, "published", me.userId ?? null).catch(() => undefined);
    throw e;
  }
}

export async function discardDraftAction(fd: FormData) {
  const { me, lib } = await draftsGate();
  const draftId = Number(fd.get("draftId"));
  if (!isDbId(draftId)) done("That draft is not on the list.", true);
  try {
    await lib.closeDraft(draftId, "discarded", me.userId ?? null);
  } catch (e) {
    if (e instanceof lib.DraftError) done(e.message, true);
    throw e;
  }
  done("Draft discarded. The live item is as it was.");
}

/** Admin idea #9 (bulkPriceChangeOn, Off): schedule new prices for a category or every item at once (Owner). */
export async function scheduleBulkPriceAction(fd: FormData) {
  const me = await requireOwner("/admin/catalog");
  const B = await import("@/lib/bulk-price");
  const { getSettings } = await import("@/lib/settings");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const rawCat = Number(fd.get("categoryId")) || 0;
  const catId = rawCat === 0 || (await import("@/lib/db-id")).isDbId(rawCat) ? rawCat : -1; // a crafted id matches no item
  const r = await B.scheduleBulk(
    st,
    { categoryId: catId, mode: fd.get("mode") === "amount" ? "amount" : "percent", value: Number(String(fd.get("value") ?? "").replace(/[$,%\s]/g, "")), round: B.bulkRoundOf(st.bulkPriceRound), effectiveFrom: String(fd.get("effectiveFrom") ?? ""), reason: String(fd.get("reason") ?? "") },
    me.userId ?? null,
  );
  done(r.ok ? `${r.count} new prices scheduled` : r.message, !r.ok);
}
