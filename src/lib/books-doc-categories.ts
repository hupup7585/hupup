import { db, schema } from "@/lib/db";

/**
 * Website-First p8 and Complete Rental System p14 (Books plan B7, N12; Dec 3, 2026): the documents' expense categories.
 * Today's list already covers equipment, repairs, fuel and vehicle, supplies, phone and software, advertising and
 * insurance, and categories can be added, renamed or turned off. Missing: cleaning and rent, and the labor name, where
 * the two documents differ (open question D2). Books Options, "Document Expense Categories":
 *  - "" (today): nothing added.
 *  - "website": the Owner's button adds Cleaning, Rent and Labor (Website-First p8).
 *  - "complete": the Owner's button adds Cleaning, Rent, Payroll and Contractors (Complete Rental System p14).
 * Each name is added once; an existing one is turned back on, never renamed. Old entries keep their category.
 */
export type DocCategoriesChoice = "" | "website" | "complete";
export const DOC_CATEGORIES: Record<Exclude<DocCategoriesChoice, "">, string[]> = {
  website: ["Cleaning", "Rent", "Labor"],
  complete: ["Cleaning", "Rent", "Payroll", "Contractors"],
};

export async function docCategoriesChoice(): Promise<DocCategoriesChoice> {
  const v = await (await import("@/lib/books-options")).booksOptionNow("booksDocCategories");
  return v === "website" || v === "complete" ? v : "";
}

export async function addDocCategories(userId: number | null): Promise<string[]> {
  const c = await docCategoriesChoice();
  if (!c) return [];
  const names = DOC_CATEGORIES[c];
  for (const name of names) {
    const [r] = await db.insert(schema.bookCategories).values({ name, kind: "expense", sortOrder: 100 }).onConflictDoUpdate({ target: schema.bookCategories.name, set: { active: true } }).returning();
    await db.insert(schema.auditLog).values({ userId, action: "books.category_added", entityType: "book_category", entityId: String(r.id), after: { name, from: `Document Expense Categories (${c})` } });
  }
  return names;
}
