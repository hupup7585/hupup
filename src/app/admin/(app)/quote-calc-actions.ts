"use server";

import { asc, eq } from "drizzle-orm";
import { currentStaff } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";

export type QuoteCatalog = {
  items: { id: number; name: string; priceCents: number }[];
  services: { id: number; name: string; priceCents: number; taxable: boolean }[];
  taxPercent: string;
  /** decided item A19 (Off): the Send by Email box shows */
  sendOn?: boolean;
};

/**
 * What the calculator's quote mode needs (Abraham, Dec 1, 2026, 4:08 PM ET): the Catalog's active items at today's
 * prices, the active services from Admin > Services (Setup included, with each one's taxable choice) and the Admin sales
 * tax rate. Read only: nothing is saved. Owner and Secretary (the staff who quote prices); anyone else gets nothing.
 */
export async function quoteCatalogAction(): Promise<QuoteCatalog | null> {
  const s = await currentStaff();
  if (!s || (s.role !== "owner" && s.role !== "secretary")) return null;
  const items = await db
    .select({ id: schema.products.id, name: schema.products.name, priceCents: schema.products.priceCents })
    .from(schema.products)
    .where(eq(schema.products.active, true))
    .orderBy(asc(schema.products.sortOrder), asc(schema.products.name), asc(schema.products.id));
  const services = (await db.select().from(schema.serviceCatalog).where(eq(schema.serviceCatalog.active, true)))
    .filter((r) => r.priceCents > 0)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name) || a.id - b.id)
    .map((r) => ({ id: r.id, name: r.name.trim(), priceCents: r.priceCents, taxable: r.taxable }));
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  return { items, services, taxPercent: String(st.salesTaxPercent ?? "0"), sendOn: (await import("@/lib/quote-send")).quoteSendOn(st) };
}
