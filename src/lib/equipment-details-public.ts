/**
 * New plan WF-26 (Website-First p6 §5, Complete Rental p8 §5.4, plan item 36; Dec 3, 2026), migration 0176: "A blower
 * requirement saved as internal never appears on the website."
 *
 * Audit (Dec 3): the equipment details on each Catalog item (products.details, migration 0160, equipmentDetailsOn) had no
 * internal/public flag; they were internal only because no public page read them. The public item details on the
 * website are a separate setting with the Owner's own words (siteItemDetails, src/lib/item-details.ts).
 *
 * Now each detail is internal unless the Owner ticks Show on Website for it on that item (products.details_public, the
 * list of ticked field names; empty = all internal, every item today). The website reads equipment details only through
 * publicEquipmentRows below, which returns only the ticked ones, and only while BOTH switches are on:
 * equipmentDetailsOn (the details exist) and equipmentDetailsPublicOn (OFF by default = today: none on the website).
 * Public pages never select products.details themselves (tests/new-plan-public-catalog.test.ts).
 */
import { eq } from "drizzle-orm";
import { equipmentDetailsOn, fieldsFor } from "@/lib/equipment-details";

const isOn = (v: unknown) => v === true || v === "true" || v === "on";
export const equipmentDetailsPublicOn = (s: Record<string, unknown>) => equipmentDetailsOn(s) && isOn(s.equipmentDetailsPublicOn);

/** The ticked names from the Edit form ("detailPublic:<Field>"), only the category's fields. */
export function publicFieldsFromForm(fd: FormData, fields: string[]): string[] {
  return fields.filter((f) => fd.get(`detailPublic:${f}`) === "1");
}

/** The public rows: only fields ticked public, filled, in the category's order; never Middletown or markup. */
export function publicDetailRows(details: unknown, detailsPublic: unknown, fields: string[]): { label: string; text: string }[] {
  const d = details && typeof details === "object" ? (details as Record<string, unknown>) : {};
  const pub = new Set(Array.isArray(detailsPublic) ? detailsPublic.filter((x): x is string => typeof x === "string") : []);
  return fields
    .filter((f) => pub.has(f) && typeof d[f] === "string" && String(d[f]).trim())
    .map((f) => ({ label: f, text: String(d[f]).trim() }))
    .filter((r) => !/\bmiddletown\b/i.test(`${r.label} ${r.text}`) && !/[<>]/.test(`${r.label}${r.text}`));
}

/** One item's public equipment details for its website page ([] while either switch is off, or nothing is public). */
export async function publicEquipmentRows(productId: number, categoryName: string, s: Record<string, unknown>): Promise<{ label: string; text: string }[]> {
  if (!equipmentDetailsPublicOn(s)) return [];
  const fields = fieldsFor(categoryName, s.equipmentDetailFields);
  if (!fields.length) return [];
  const { db, schema } = await import("@/lib/db");
  const [row] = await db.select({ details: schema.products.details, detailsPublic: schema.products.detailsPublic }).from(schema.products).where(eq(schema.products.id, productId)).limit(1);
  return row ? publicDetailRows(row.details, row.detailsPublic, fields) : [];
}
