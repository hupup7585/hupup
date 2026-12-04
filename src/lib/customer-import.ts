import { inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { toE164 } from "@/lib/phone";

/**
 * New plan A484 (Dec 3, 2026): add customers from spreadsheet rows (Owner and Secretary). Off by default
 * (customerImportOn). Columns: Name, Phone, Email, Address. A phone already on a customer is skipped, never
 * changed. Nobody is messaged, consent is never set (marketing stays off), and nothing is deleted.
 */
export function customerImportOn(s: Record<string, unknown>): boolean {
  return s.customerImportOn === true;
}

export type CustomerRow = { line: number; name: string; phone: string | null; email: string | null; address: string | null; error: string | null };

const plain = (v: string, max: number) => v.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, max);

export function parseCustomerRows(text: string): CustomerRow[] {
  const out: CustomerRow[] = [];
  String(text ?? "").split(/\r?\n/).slice(0, 501).forEach((raw, i) => {
    if (!raw.trim()) return;
    const cells = (raw.includes("\t") ? raw.split("\t") : raw.split(",")).map((c) => c.trim().replace(/^"|"$/g, ""));
    if (i === 0 && /^name$/i.test(cells[0] ?? "")) return; // a heading row
    const [n = "", p = "", e = "", ...rest] = cells;
    const name = plain(n, 120);
    const phone = toE164(p);
    const email = plain(e, 200) || null;
    const address = plain(rest.join(", "), 300) || null;
    let error: string | null = null;
    if (!name && !phone) error = "Needs a name or a phone";
    else if (p.trim() && !phone) error = `The phone "${plain(p, 30)}" is not a phone number`;
    else if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) error = `The email "${email}" is not an email address`;
    out.push({ line: i + 1, name, phone, email, address, error });
  });
  return out.slice(0, 500);
}

export class CustomerImportError extends Error {}

/**
 * Adds the rows. If any row has a mistake nothing is added and the line is named. Phones already saved (or repeated in
 * the paste) are skipped. record: auditLog "customer.import".
 */
export async function importCustomers(text: string, userId: number | null): Promise<{ added: number[]; skipped: { line: number; reason: string }[] }> {
  const rows = parseCustomerRows(text);
  if (!rows.length) throw new CustomerImportError("Paste at least one row.");
  const bad = rows.find((r) => r.error);
  if (bad) throw new CustomerImportError(`Line ${bad.line}: ${bad.error}. Nothing was added.`);
  const phones = rows.map((r) => r.phone).filter((p): p is string => !!p);
  const have = new Set(
    phones.length ? (await db.select({ phone: schema.customers.phone }).from(schema.customers).where(inArray(schema.customers.phone, phones))).map((r) => r.phone) : [],
  );
  const added: number[] = [];
  const skipped: { line: number; reason: string }[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.phone && have.has(r.phone)) { skipped.push({ line: r.line, reason: "phone already a customer" }); continue; }
    if (r.phone && seen.has(r.phone)) { skipped.push({ line: r.line, reason: "phone twice in the rows" }); continue; }
    if (r.phone) seen.add(r.phone);
    const [c] = await db.insert(schema.customers).values({ name: r.name || null, phone: r.phone, email: r.email, address: r.address }).returning({ id: schema.customers.id });
    added.push(c.id);
  }
  await db.insert(schema.auditLog).values({ userId, action: "customer.import", entityType: "customer", entityId: String(added[0] ?? 0), after: { added: added.length, ids: added, skipped } });
  return { added, skipped };
}
