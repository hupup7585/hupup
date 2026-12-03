import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { todayISO } from "@/lib/dates";

/**
 * Customer data request (deep check A-33, Abraham, Dec 2, 2026, 8:40 PM ET). Owner only.
 * - Download everything about one customer: their record, orders, texts, consents, terms records and invoices, one
 *   sheet each (Excel). Logged.
 * - Erase personal details (only while the Owner's switch privacyEraseOn is on; Off by default): name becomes
 *   "Erased {date}", phone, email, address and notes are cleared, and the orders' text number and delivery address
 *   are cleared. Orders, amounts, payments and invoices stay for the books; the text consent and terms history stays as
 *   the law requires (by phone number); a STOP stays. The Owner types "erase {customer number}" to confirm. Logged
 *   (which fields, never their old values).
 */
const TABLES: { name: string; table: string }[] = [
  { name: "Orders", table: "orders" },
  { name: "Texts", table: "messages" },
  { name: "Text Consents", table: "sms_consents" },
  { name: "Terms Records", table: "terms_acceptances" },
  { name: "Invoices", table: "book_invoices" },
  { name: "Other Contacts", table: "customer_contacts" }, // new plan WF-4.2-3
];

const cell = (v: unknown): string => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v));
function sheetOf(name: string, rows: Record<string, unknown>[]) {
  const header = rows.length ? Object.keys(rows[0]) : ["(none)"];
  return { name, header, rows: rows.map((r) => header.map((h) => cell(r[h]))) };
}

export async function customerSheets(customerId: number) {
  const [c] = (await db.execute(sql`SELECT * FROM customers WHERE id = ${customerId}`)).rows as Record<string, unknown>[];
  if (!c) return null;
  const sheets = [sheetOf("Customer", [c])];
  for (const t of TABLES) {
    const rows = (await db.execute(sql`SELECT * FROM ${sql.identifier(t.table)} WHERE customer_id = ${customerId} ORDER BY id`)).rows as Record<string, unknown>[];
    sheets.push(sheetOf(t.name, rows));
  }
  // consents recorded by phone (before a customer record existed) belong to them too
  if (c.phone) {
    const byPhone = (await db.execute(sql`SELECT * FROM sms_consents WHERE phone = ${String(c.phone)} AND (customer_id IS NULL OR customer_id <> ${customerId}) ORDER BY id`)).rows as Record<string, unknown>[];
    if (byPhone.length) sheets.push(sheetOf("Consents by Phone", byPhone));
  }
  return sheets;
}

export const eraseConfirmWords = (customerId: number) => `erase ${customerId}`;
export const privacyEraseOn = (st: Record<string, unknown>) => st.privacyEraseOn === true;

export async function erasePersonalDetails(customerId: number, typed: string, who: { userId: number | null; role: string }, st: Record<string, unknown>): Promise<{ ok: boolean; message: string }> {
  if (who.role !== "owner") return { ok: false, message: "Only the Owner can erase a customer's details." };
  if (!privacyEraseOn(st)) return { ok: false, message: "Erasing is off in All Settings." };
  if (typed.trim().toLowerCase() !== eraseConfirmWords(customerId)) return { ok: false, message: `To confirm, type: ${eraseConfirmWords(customerId)}` };
  const [c] = await db.select().from(schema.customers).where(eq(schema.customers.id, customerId)).limit(1);
  if (!c) return { ok: false, message: "Customer not found." };
  const label = `Erased ${todayISO()}`;
  await db.transaction(async (tx) => {
    await tx.update(schema.customers).set({ name: label, phone: null, email: null, address: null, notes: null }).where(eq(schema.customers.id, customerId));
    await tx.update(schema.orders).set({ textPhone: null, deliveryAddress: null }).where(eq(schema.orders.customerId, customerId));
    // new plan WF-4.2-3: the other phones, emails, addresses and people are blanked too (the rows stay, marked removed)
    await tx.update(schema.customerContacts).set({ value: "Erased", label: null, removedAt: sql`COALESCE(${schema.customerContacts.removedAt}, now())`, removedBy: sql`COALESCE(${schema.customerContacts.removedBy}, ${who.userId})` }).where(eq(schema.customerContacts.customerId, customerId));
    await tx.insert(schema.auditLog).values({ userId: who.userId, action: "customer.erased", entityType: "customer", entityId: String(customerId), after: { fields: ["name", "phone", "email", "address", "notes", "orders.text_phone", "orders.delivery_address", "customer_contacts.value"], kept: "orders, amounts, payments, invoices, consent and terms history" } });
  });
  return { ok: true, message: `Personal details erased (${label}). Orders, payments, invoices and the consent history are kept.` };
}
