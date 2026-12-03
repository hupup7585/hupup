import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { toE164 } from "@/lib/phone";

/**
 * New plan WF-4.2-3 / WF-4.2-4 (Website-First p.5, Dec 3, 2026): a customer's other phones, emails, addresses and people
 * allowed to act for them, and the customer's type from the Owner's list (setting customerTypes, one a line). Behind the
 * Owner's switch customerContactsOn (default Off = not shown, as today). Staff only: nothing here is sent to anyone.
 * A removed contact is kept with who removed it and when; every change is in the activity log.
 */
export const CONTACT_KINDS = ["phone", "email", "address", "person"] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];
export const CONTACT_KIND_LABEL: Record<ContactKind, string> = { phone: "Phone", email: "Email", address: "Address", person: "Person Allowed to Act for Them" };
export const CONTACT_MAX = 200;
export const LABEL_MAX = 60;

export class ContactError extends Error {}

export const contactsOn = (s: Record<string, unknown>) => s.customerContactsOn === true;

/** The Owner's customer types, one a line (blank lines and repeats left out). */
export function customerTypes(raw: unknown): string[] {
  const seen = new Set<string>();
  return String(raw ?? "")
    .split("\n")
    .map((t) => t.replace(/\s+/g, " ").trim())
    .filter((t) => t && t.length <= 40 && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
}

/** Checks a contact the way staff typed it; a phone is saved as +1 and 10 digits. */
export function parseContact(kindRaw: unknown, valueRaw: unknown, labelRaw: unknown): { kind: ContactKind; value: string; label: string | null } {
  const kind = String(kindRaw ?? "") as ContactKind;
  if (!CONTACT_KINDS.includes(kind)) throw new ContactError("Choose what kind of contact it is.");
  const raw = String(valueRaw ?? "").replace(/\s+/g, " ").trim();
  const label = String(labelRaw ?? "").replace(/\s+/g, " ").trim().slice(0, LABEL_MAX) || null;
  if (!raw) throw new ContactError("Type the contact first.");
  if (raw.length > CONTACT_MAX) throw new ContactError(`Keep it under ${CONTACT_MAX} letters.`);
  if (/[<>]/.test(raw) || (label && /[<>]/.test(label))) throw new ContactError("Plain words, without < or >.");
  if (kind === "phone") {
    const p = toE164(raw);
    if (!p) throw new ContactError("That phone number is not complete. Type all 10 digits.");
    return { kind, value: p, label };
  }
  if (kind === "email") {
    const e = raw.toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e)) throw new ContactError("That email address is not complete.");
    return { kind, value: e, label };
  }
  return { kind, value: raw, label };
}

export async function listContacts(customerId: number) {
  return db
    .select()
    .from(schema.customerContacts)
    .where(and(eq(schema.customerContacts.customerId, customerId), isNull(schema.customerContacts.removedAt)))
    .orderBy(asc(schema.customerContacts.kind), asc(schema.customerContacts.id));
}

export async function addContact(customerId: number, kindRaw: unknown, valueRaw: unknown, labelRaw: unknown, userId: number | null) {
  const c = parseContact(kindRaw, valueRaw, labelRaw);
  // Audit (Dec 3, 2026): the customer row is locked first, so a double click adds the contact once
  return db.transaction(async (tx) => {
    const [cust] = await tx.select({ id: schema.customers.id, phone: schema.customers.phone, email: schema.customers.email }).from(schema.customers).where(eq(schema.customers.id, customerId)).limit(1).for("update");
    if (!cust) throw new ContactError("Customer not found.");
    if ((c.kind === "phone" && c.value === cust.phone) || (c.kind === "email" && c.value === (cust.email ?? "").toLowerCase())) throw new ContactError("That is already the customer's main contact.");
    const now = await tx.select({ kind: schema.customerContacts.kind, value: schema.customerContacts.value }).from(schema.customerContacts).where(and(eq(schema.customerContacts.customerId, customerId), isNull(schema.customerContacts.removedAt)));
    if (now.some((x) => x.kind === c.kind && x.value.toLowerCase() === c.value.toLowerCase())) throw new ContactError("That contact is already on the list.");
    const [row] = await tx.insert(schema.customerContacts).values({ customerId, ...c, createdBy: userId }).returning();
    await tx.insert(schema.auditLog).values({ userId, action: "customer.contact_added", entityType: "customer", entityId: String(customerId), after: { id: row.id, ...c } });
    return row;
  });
}

export async function removeContact(customerId: number, contactId: number, userId: number | null) {
  const [row] = await db
    .update(schema.customerContacts)
    .set({ removedAt: new Date(), removedBy: userId })
    .where(and(eq(schema.customerContacts.id, contactId), eq(schema.customerContacts.customerId, customerId), isNull(schema.customerContacts.removedAt)))
    .returning();
  if (!row) throw new ContactError("That contact is not on this customer.");
  await db.insert(schema.auditLog).values({ userId, action: "customer.contact_removed", entityType: "customer", entityId: String(customerId), before: { id: row.id, kind: row.kind, value: row.value, label: row.label } });
}

/** Sets the customer's type: one from the Owner's list, or empty. */
export async function setCustomerType(customerId: number, typeRaw: unknown, list: string[], userId: number | null) {
  const t = String(typeRaw ?? "").trim();
  const type = t ? list.find((x) => x.toLowerCase() === t.toLowerCase()) : null;
  if (t && !type) throw new ContactError("Choose a type from the list.");
  const [before] = await db.select({ customerType: schema.customers.customerType }).from(schema.customers).where(eq(schema.customers.id, customerId)).limit(1);
  if (!before) throw new ContactError("Customer not found.");
  if ((before.customerType ?? null) === (type ?? null)) return;
  await db.update(schema.customers).set({ customerType: type ?? null }).where(eq(schema.customers.id, customerId));
  await db.insert(schema.auditLog).values({ userId, action: "customer.type_changed", entityType: "customer", entityId: String(customerId), before: { type: before.customerType }, after: { type: type ?? null } });
}
