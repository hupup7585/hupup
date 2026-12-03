import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan WF-3.3-2 (Dec 3, 2026): drafts for changes to a live Catalog item. Behind catalogDraftsOn (default Off =
 * Save Item goes live at once, as today). With it on, an item's Edit form also has Save as Draft: what was typed is kept
 * here (one open draft an item; saving again replaces it) and the live item is not changed. Publish Draft puts it live
 * through the same Save Item checks; Discard Draft drops it. Published and discarded drafts are kept with who and when.
 *
 * Open question for Abraham: does every edit of a live item have to go through a draft, or is the draft a choice next
 * to Save Item? Built as a choice (Save Item still works) until he says.
 */
export const catalogDraftsOn = (s: Record<string, unknown>) => s.catalogDraftsOn === true;

/** The Edit form's fields that a draft keeps (the same names Save Item reads). */
export const DRAFT_FIELDS = ["name", "categoryId", "price", "quantity", "stockGroup", "sortOrder", "sizeOrder", "description", "dimensions", "spokenDescription", "active", "phoneMenuOk", "allowContraction"] as const;
export const DRAFT_LABEL: Record<string, string> = { name: "Name", categoryId: "Category", price: "Price", quantity: "Units Owned", stockGroup: "Shares Stock With", sortOrder: "Phone Menu Order", sizeOrder: "Size Order", description: "Description", dimensions: "Dimensions", spokenDescription: "Phone Description", active: "Active", phoneMenuOk: "Rename on Phone Menu", allowContraction: "Approved Contraction" };

export class DraftError extends Error {}

export function draftFields(fd: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of DRAFT_FIELDS) {
    const v = fd.get(k);
    if (typeof v === "string") out[k] = v.slice(0, 4000);
  }
  return out;
}

export function draftForm(productId: number, fields: Record<string, unknown>): FormData {
  const fd = new FormData();
  fd.set("id", String(productId));
  for (const k of DRAFT_FIELDS) if (typeof fields[k] === "string") fd.set(k, fields[k] as string);
  return fd;
}

const open = (productId: number) => and(eq(schema.catalogDrafts.productId, productId), isNull(schema.catalogDrafts.publishedAt), isNull(schema.catalogDrafts.discardedAt));

/** Audit (Dec 3, 2026): the live values a draft starts from, kept with it; Publish refuses when one changed since. */
type LiveItem = { name: string; categoryId: number; priceCents: number; quantity: number; stockGroup: string | null; sortOrder: number; sizeOrder: number | null; description: string | null; dimensions: string | null; spokenDescription: string | null; active: boolean };
export const BASE_KEY = "__live";
export function liveBase(p: LiveItem): Record<string, string> {
  return { name: p.name, categoryId: String(p.categoryId), price: (p.priceCents / 100).toFixed(2), quantity: String(p.quantity), stockGroup: p.stockGroup ?? "", sortOrder: String(p.sortOrder), sizeOrder: p.sizeOrder === null ? "" : String(p.sizeOrder), description: p.description ?? "", dimensions: p.dimensions ?? "", spokenDescription: p.spokenDescription ?? "", active: p.active ? "on" : "" };
}
/** The fields changed on the live item since the draft was saved (labels; empty = none, or an older draft without a base). */
export function changedSince(fields: Record<string, unknown>, p: LiveItem): string[] {
  const base = fields[BASE_KEY];
  if (!base || typeof base !== "object") return [];
  const now = liveBase(p);
  return Object.entries(base as Record<string, unknown>).filter(([k, v]) => k in now && String(v ?? "") !== now[k]).map(([k]) => DRAFT_LABEL[k] ?? k);
}

export async function openDraft(productId: number) {
  const [d] = await db.select().from(schema.catalogDrafts).where(open(productId)).limit(1);
  return d ?? null;
}

export async function openDrafts() {
  return db.select().from(schema.catalogDrafts).where(and(isNull(schema.catalogDrafts.publishedAt), isNull(schema.catalogDrafts.discardedAt)));
}

/** Saves (or replaces) the item's open draft. The live item is not changed. */
export async function saveDraft(productId: number, fields: Record<string, string>, userId: number | null) {
  const [p] = await db.select().from(schema.products).where(eq(schema.products.id, productId)).limit(1);
  if (!p || p.trashedAt) throw new DraftError("That item is not in Catalog.");
  fields = { ...fields, [BASE_KEY]: liveBase(p) as never };
  if (!fields.name?.trim()) throw new DraftError("Name, category, price and units owned are required");
  return db.transaction(async (tx) => {
    await tx.execute((await import("drizzle-orm")).sql`SELECT id FROM products WHERE id = ${productId} FOR UPDATE`);
    const [was] = await tx.select().from(schema.catalogDrafts).where(open(productId)).limit(1);
    const [row] = was
      ? await tx.update(schema.catalogDrafts).set({ fields, updatedAt: new Date(), createdBy: userId }).where(eq(schema.catalogDrafts.id, was.id)).returning()
      : await tx.insert(schema.catalogDrafts).values({ productId, fields, createdBy: userId }).returning();
    await tx.insert(schema.auditLog).values({ userId, action: "catalog.draft_saved", entityType: "product", entityId: String(productId), after: { draftId: row.id, fields } });
    return row;
  });
}

export async function closeDraft(draftId: number, how: "published" | "discarded", userId: number | null) {
  const set = how === "published" ? { publishedAt: new Date(), publishedBy: userId } : { discardedAt: new Date(), discardedBy: userId };
  const [row] = await db.update(schema.catalogDrafts).set(set).where(and(eq(schema.catalogDrafts.id, draftId), isNull(schema.catalogDrafts.publishedAt), isNull(schema.catalogDrafts.discardedAt))).returning();
  if (!row) throw new DraftError("That draft was already published or discarded.");
  await db.insert(schema.auditLog).values({ userId, action: `catalog.draft_${how}`, entityType: "product", entityId: String(row.productId), after: { draftId } });
  return row;
}

/** What the draft would change, for the box on Catalog (field label, live value, draft value). */
export function draftChanges(p: { name: string; categoryId: number; priceCents: number; quantity: number; stockGroup: string | null; sortOrder: number; sizeOrder: number | null; description: string; dimensions: string; spokenDescription: string; active: boolean }, f: Record<string, unknown>, catName: (id: number) => string) {
  const live: Record<string, string> = {
    name: p.name,
    categoryId: catName(p.categoryId),
    price: (p.priceCents / 100).toFixed(2),
    quantity: String(p.quantity),
    stockGroup: p.stockGroup ?? "",
    sortOrder: String(p.sortOrder),
    sizeOrder: p.sizeOrder === null ? "" : String(p.sizeOrder),
    description: p.description ?? "",
    dimensions: p.dimensions ?? "",
    spokenDescription: p.spokenDescription ?? "",
    active: p.active ? "On" : "Off",
  };
  const draft = (k: string) => (k === "active" ? (f.active === "on" ? "On" : "Off") : k === "categoryId" ? catName(Number(f.categoryId)) : k === "price" ? (Number.isFinite(Number(String(f.price).replace(/[$,]/g, ""))) ? Number(String(f.price).replace(/[$,]/g, "")).toFixed(2) : String(f.price ?? "")) : String(f[k] ?? "").trim());
  return Object.keys(live)
    .filter((k) => k === "active" || k in f)
    .map((k) => ({ field: DRAFT_LABEL[k], live: live[k], draft: draft(k) }))
    .filter((c) => c.live.trim() !== c.draft);
}
