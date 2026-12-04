import { desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/*
 * Main proof CR-B51 (Complete Rental p8 §6.1 "optional quote lines"; §6.2 "optional add-ons"; checklist A302
 * "optional items on quote (client may accept)"). On a saved quote, staff list optional items: shown with their
 * Catalog price beside the quote, never in its total, never holding stock. When the customer says yes (by phone,
 * to staff), staff accept a line: it moves into the quote as a new version (versions stay as they were, WF-11), priced
 * the same way as New Booking. Owner switch optionalQuoteLinesOn, Off to start: refused (today: no optional lines).
 * Staff only; nothing is sent to the customer and nothing is charged.
 */
export function optionalQuoteLinesOn(s: Record<string, unknown>): boolean {
  return s.optionalQuoteLinesOn === true || s.optionalQuoteLinesOn === "true";
}

type Form = { [k: string]: unknown; items: Record<string, number>; optional?: Record<string, number>; date: string; phone: string; address: string; thuSun: boolean; taxExempt: boolean };

async function settings() {
  return (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
}

async function latest(quoteId: number) {
  const [v] = await db.select().from(schema.posQuoteVersions).where(eq(schema.posQuoteVersions.quoteId, quoteId)).orderBy(desc(schema.posQuoteVersions.version)).limit(1);
  return v ?? null;
}

async function saveVersion(quoteId: number, form: Form, userId: number | null) {
  const { quoteBooking } = await import("@/lib/services/pricing");
  const items = Object.entries(form.items).map(([id, qty]) => ({ productId: Number(id), qty: Number(qty) }));
  const priced = await quoteBooking({ items, eventDate: form.date, thuSun: form.thuSun === true, phone: form.phone || null, address: form.address || null, taxExempt: form.taxExempt === true });
  const { saveQuoteVersion } = await import("@/lib/pos-quotes");
  return saveQuoteVersion(form as never, priced, quoteId, userId);
}

/** Set the optional lines of a quote ({ itemId: qty }); a new version of the quote. */
export async function setOptionalLines(quoteId: number, optional: Record<string, unknown>, userId: number | null): Promise<{ ok: boolean; message: string; version?: number }> {
  if (!optionalQuoteLinesOn(await settings())) return { ok: false, message: "Optional quote lines are off. The Owner turns them on in Settings." };
  const v = await latest(quoteId);
  if (!v) return { ok: false, message: "That quote is not on the list." };
  const clean: Record<string, number> = {};
  for (const [id, n] of Object.entries(optional ?? {})) {
    const q = Number(n);
    if (q === 0) continue;
    if (!/^\d{1,9}$/.test(id) || !Number.isInteger(q) || q < 1 || q > 99) return { ok: false, message: "Each quantity must be a whole number from 1 to 99." };
    clean[id] = q;
  }
  const ids = Object.keys(clean).map(Number);
  if (ids.length) {
    const found = await db.select({ id: schema.products.id }).from(schema.products).where(inArray(schema.products.id, ids));
    if (found.length !== ids.length) return { ok: false, message: "One of these items is not in the Catalog." };
  }
  const form: Form = { ...(v.form as Form), optional: clean };
  if (!Object.keys(clean).length) delete form.optional;
  const r = await saveVersion(quoteId, form, userId);
  return { ok: true, message: `Saved as version ${r.version}. Optional lines are not in the total.`, version: r.version };
}

/** The optional lines of a quote's latest version, each with its Catalog price (not in the quote's total). */
export async function optionalLinesOf(quoteId: number): Promise<{ productId: number; name: string; qty: number; unitCents: number; lineCents: number }[]> {
  const v = await latest(quoteId);
  const opt = ((v?.form as Form | undefined)?.optional ?? {}) as Record<string, number>;
  const ids = Object.keys(opt).map(Number).filter((n) => n > 0);
  if (!ids.length) return [];
  const prods = await db.select({ id: schema.products.id, name: schema.products.name, priceCents: schema.products.priceCents }).from(schema.products).where(inArray(schema.products.id, ids));
  return prods.map((p) => ({ productId: p.id, name: p.name, qty: Number(opt[String(p.id)]), unitCents: p.priceCents, lineCents: p.priceCents * Number(opt[String(p.id)]) }));
}

/** The customer said yes to one optional line: it moves into the quote, priced, as a new version. */
export async function acceptOptionalLine(quoteId: number, productId: number, userId: number | null): Promise<{ ok: boolean; message: string; version?: number }> {
  if (!optionalQuoteLinesOn(await settings())) return { ok: false, message: "Optional quote lines are off. The Owner turns them on in Settings." };
  const v = await latest(quoteId);
  if (!v) return { ok: false, message: "That quote is not on the list." };
  const form = { ...(v.form as Form) };
  const opt = { ...(form.optional ?? {}) };
  const qty = Number(opt[String(productId)] ?? 0);
  if (!qty) return { ok: false, message: "That item is not an optional line on this quote." };
  delete opt[String(productId)];
  form.items = { ...form.items, [String(productId)]: Math.min(99, Number(form.items[String(productId)] ?? 0) + qty) };
  if (Object.keys(opt).length) form.optional = opt;
  else delete form.optional;
  const r = await saveVersion(quoteId, form, userId);
  await db.insert(schema.auditLog).values({ userId, action: "pos.quote_optional_accepted", entityType: "pos_quote", entityId: String(quoteId), after: { productId, qty, version: r.version } });
  return { ok: true, message: `Added to the quote as version ${r.version}.`, version: r.version };
}
