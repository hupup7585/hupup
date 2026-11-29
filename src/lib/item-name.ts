/**
 * Item names with their category (Abraham, Nov 28, 2026, 8:03 PM): "display the name and category as: jumping
 * balloon - wheel thrill". Shown as "<Category> - <Item name>" on New booking, the order page and the receipt.
 * The names come from the Catalog exactly as typed there; with no category, the item name alone.
 */
export function itemDisplayName(category: string | null | undefined, name: string): string {
  const c = (category ?? "").trim();
  return c ? `${c} - ${name}` : name;
}

/** The item's catalog photo (the one set in Catalog), else its category's photo, else none. */
export function itemPhoto(p: { imageUrl?: string | null }, c?: { imageUrl?: string | null } | null): string | null {
  return p.imageUrl || c?.imageUrl || null;
}
