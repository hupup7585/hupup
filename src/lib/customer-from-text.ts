import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New-plan item A41 (Complete Rental System A-41, Dec 3, 2026): staff create a customer from a text conversation
 * (Messages > the conversation > "Save as Customer", only while customerFromTextOn is on; off = as today). A number
 * that already has a customer only gets an empty name or email filled in: nothing is ever overwritten or deleted.
 */
export const FROM_TEXT_ERRORS = { name: "Write the customer's name.", email: "That email address does not look right.", phone: "That phone number is not valid.", off: "Saving a customer from a text is off (All Settings, customerFromTextOn)." } as const;
export type FromTextError = keyof typeof FROM_TEXT_ERRORS;
export type FromTextResult = { ok: true; customerId: number; created: boolean } | { ok: false; error: FromTextError };

export async function customerFromText(phone: string, input: { name: string; email: string }, userId: number | null): Promise<FromTextResult> {
  const name = input.name.replace(/\s+/g, " ").trim().slice(0, 120);
  const email = input.email.trim().toLowerCase().slice(0, 200);
  if (!name) return { ok: false, error: "name" };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "email" };
  const [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, phone)).limit(1);
  if (c) {
    const set: Partial<typeof schema.customers.$inferInsert> = {};
    if (!c.name?.trim()) set.name = name;
    if (email && !c.email?.trim()) set.email = email;
    if (Object.keys(set).length) await db.update(schema.customers).set(set).where(eq(schema.customers.id, c.id));
    await db.insert(schema.auditLog).values({ userId, action: "customer.from_text", entityType: "customer", entityId: String(c.id), before: { name: c.name, email: c.email }, after: set });
    return { ok: true, customerId: c.id, created: false };
  }
  const [n] = await db.insert(schema.customers).values({ phone, name, email: email || null }).returning({ id: schema.customers.id });
  await db.insert(schema.auditLog).values({ userId, action: "customer.from_text", entityType: "customer", entityId: String(n.id), after: { phone, name, email: email || null } });
  return { ok: true, customerId: n.id, created: true };
}
