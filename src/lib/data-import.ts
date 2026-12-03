import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { toE164 } from "@/lib/phone";
import { parseMoneyToCents } from "@/lib/money";

/*
 * Main proof 4 (Dec 3, 2026), checklist A836 (Complete Rental Appendix A p51, "Import data from another system: bring in
 * customers, items, orders"). Orders already come in through the Paper Order Import (CR-17, outageImportOn; past orders
 * with pastOrderImportOn). This adds the other two, behind the Owner switch dataImportOn (Off to start = the page and
 * the actions are not there, as today):
 *  - customers: "name | phone | email | address" (email and address optional). A phone already on a customer is skipped:
 *    an import never changes an existing customer. Nothing is sent to anyone; no consent is recorded.
 *  - items: "category | item name | price | units owned". The category must exist (by name). A name already in that
 *    category is skipped. New items are saved turned OFF (hidden from the phone line, the website and New Booking) until
 *    the Owner checks them and turns each one on in the Catalog; nothing a customer sees changes.
 * First a dry run (nothing saved), then Confirm. Owner only. Each confirmed import writes one activity log row.
 */

export const DATA_IMPORT_PATH = "/admin/owner-settings/data-import";
export const MAX_IMPORT_LINES = 500;
export type ImportKind = "customers" | "items";
export type Who = { userId: number | null; role: string };
export type ImportLine = { n: number; raw: string; verdict: "add" | "added" | "skip" | "bad"; why: string; id?: number };

export const dataImportOn = (st: Record<string, unknown>) => st.dataImportOn === true || st.dataImportOn === "true";

export function dataImportRefusal(st: Record<string, unknown>, who: Who | null): string | null {
  if (!dataImportOn(st)) return "Data Import is switched off (All Settings: Import Customers and Items from Another System).";
  if (!who || who.role !== "owner") return "Only the Owner can import data.";
  return null;
}

const split = (raw: string) => (raw.includes("\t") ? raw.split("\t") : raw.split("|")).map((x) => x.trim());
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type CustomerRow = { name: string; phone: string; email: string | null; address: string | null };
type ItemRow = { categoryId: number; category: string; name: string; priceCents: number; quantity: number };

function parseCustomer(raw: string): CustomerRow | string {
  const p = split(raw);
  while (p.length > 2 && p[p.length - 1] === "") p.pop();
  if (p.length < 2 || p.length > 4) return `Needs 2 to 4 parts separated by | (name | phone | email | address); found ${p.length}.`;
  const [name, phoneRaw, email = "", address = ""] = p;
  if (!name || name.length > 120) return "The customer's name is missing or too long.";
  const phone = toE164(phoneRaw);
  if (!phone) return "The phone number doesn't look right.";
  if (email && !EMAIL.test(email)) return "The email address doesn't look right.";
  if (address.length > 300) return "The address is too long.";
  return { name, phone, email: email || null, address: address || null };
}

function parseItem(raw: string, categories: { id: number; name: string }[]): ItemRow | string {
  const p = split(raw);
  if (p.length !== 4) return `Needs 4 parts separated by | (category | item name | price | units owned); found ${p.length}.`;
  const [catName, name, priceRaw, qtyRaw] = p;
  const cat = categories.find((c) => c.name.trim().toLowerCase() === catName.toLowerCase());
  if (!cat) return `There is no category named "${catName}" in the Catalog.`;
  if (!name || name.length > 120) return "The item name is missing or too long.";
  const priceCents = parseMoneyToCents(priceRaw);
  if (priceCents === null || priceCents > 10_000_000) return "The price doesn't look right (write it like 189 or $189.99).";
  if (!/^\d{1,3}$/.test(qtyRaw)) return "Units owned must be a whole number, 0 to 999.";
  return { categoryId: cat.id, category: cat.name, name, priceCents, quantity: Number(qtyRaw) };
}

const linesOf = (text: string) =>
  String(text ?? "")
    .split(/\r?\n/)
    .map((raw, i) => ({ n: i + 1, raw: raw.trim() }))
    .filter((l) => l.raw);

/** The dry run (confirm = false: nothing saved) or the import itself (confirm = true). */
export async function runDataImport(kind: ImportKind, text: string, who: Who | null, confirm: boolean): Promise<{ ok: false; message: string } | { ok: true; lines: ImportLine[] }> {
  const no = dataImportRefusal((await getSettings()) as unknown as Record<string, unknown>, who);
  if (no) return { ok: false, message: no };
  if (kind !== "customers" && kind !== "items") return { ok: false, message: "Choose customers or items." };
  const lines = linesOf(text);
  if (!lines.length) return { ok: false, message: "Paste at least one line." };
  if (lines.length > MAX_IMPORT_LINES) return { ok: false, message: `At most ${MAX_IMPORT_LINES} lines at a time.` };
  const out: ImportLine[] = [];
  const seen = new Set<string>();
  if (kind === "customers") {
    for (const l of lines) {
      const r = parseCustomer(l.raw);
      if (typeof r === "string") {
        out.push({ n: l.n, raw: l.raw, verdict: "bad", why: r });
        continue;
      }
      const [found] = await db.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.phone, r.phone)).limit(1);
      if (found || seen.has(r.phone)) {
        out.push({ n: l.n, raw: l.raw, verdict: "skip", why: found ? "Already a customer with this phone; not changed." : "The same phone is on an earlier line.", ...(found ? { id: found.id } : {}) });
        continue;
      }
      seen.add(r.phone);
      if (!confirm) {
        out.push({ n: l.n, raw: l.raw, verdict: "add", why: `Would add ${r.name}.` });
        continue;
      }
      const [c] = await db.insert(schema.customers).values({ name: r.name, phone: r.phone, email: r.email, address: r.address }).returning({ id: schema.customers.id });
      out.push({ n: l.n, raw: l.raw, verdict: "added", why: `Added ${r.name}.`, id: c.id });
    }
  } else {
    const categories = await db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories);
    for (const l of lines) {
      const r = parseItem(l.raw, categories);
      if (typeof r === "string") {
        out.push({ n: l.n, raw: l.raw, verdict: "bad", why: r });
        continue;
      }
      const key = `${r.categoryId}|${r.name.toLowerCase()}`;
      const dup = (await db.execute(sql`SELECT id FROM products WHERE category_id = ${r.categoryId} AND lower(name) = ${r.name.toLowerCase()} LIMIT 1`)).rows[0] as { id?: number } | undefined;
      if (dup?.id || seen.has(key)) {
        out.push({ n: l.n, raw: l.raw, verdict: "skip", why: dup?.id ? `"${r.name}" is already in ${r.category}; not changed.` : "The same item is on an earlier line.", ...(dup?.id ? { id: Number(dup.id) } : {}) });
        continue;
      }
      seen.add(key);
      if (!confirm) {
        out.push({ n: l.n, raw: l.raw, verdict: "add", why: `Would add ${r.name} to ${r.category}, turned off.` });
        continue;
      }
      const [p] = await db.insert(schema.products).values({ categoryId: r.categoryId, name: r.name, priceCents: r.priceCents, quantity: r.quantity, active: false }).returning({ id: schema.products.id });
      out.push({ n: l.n, raw: l.raw, verdict: "added", why: `Added ${r.name} to ${r.category}, turned off until you turn it on in the Catalog.`, id: p.id });
    }
  }
  if (confirm) {
    const added = out.filter((l) => l.verdict === "added").map((l) => l.id);
    await db.insert(schema.auditLog).values({ userId: who!.userId, action: `data_import.${kind}`, entityType: kind === "customers" ? "customer" : "product", entityId: null, after: { added, skipped: out.filter((l) => l.verdict === "skip").length, bad: out.filter((l) => l.verdict === "bad").length } });
  }
  return { ok: true, lines: out };
}
