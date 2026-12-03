import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { signingSecret } from "@/lib/secret";
import { toE164 } from "@/lib/phone";

/**
 * Customer account page (deep check A-21, Abraham, Dec 2, 2026, 8:40 PM ET). Off by default (customerAccountOn), and
 * its customer words (the page and the code text) stay a draft until approved (customerAccountWordsApproved): until
 * both, /account shows nothing (not found).
 * - The customer types their phone; a 6-digit code is texted (approved words, {code}); 10 minutes, 5 wrong tries.
 * - Signed in (a signed cookie, 1 day): their own bookings only (the customer record with that phone), each with
 *   the balance and the pay link, their invoices (and receipts) by the invoice link, and a box to update the address.
 * - No new booking here until website booking exists (W-07).
 * Codes are kept only as a keyed hash in the activity log (account.code); every sign-in and change is logged.
 */
export const ACCOUNT_COOKIE = "hu_acct";
const CODE_MINUTES = 10;
const MAX_WRONG = 5;
const MAX_SENDS_HOUR = 3;

export type AccountSettings = Record<string, unknown>;
export const accountOn = (st: AccountSettings) => st.customerAccountOn === true && st.customerAccountWordsApproved === true;
export function codeWords(st: AccountSettings, code: string): string | null {
  const w = String(st.customerAccountCodeWords ?? "").trim();
  return st.customerAccountWordsApproved === true && w.includes("{code}") ? w.split("{code}").join(code) : null;
}

const keyed = (s: string) => createHmac("sha256", signingSecret()).update(s).digest("hex");
const codeHash = (phone: string, code: string) => keyed(`account-code:${phone}:${code}`);

async function countSince(action: string, phone: string, minutes: number): Promise<number> {
  const r = await db.execute(sql`SELECT COUNT(*)::int AS n FROM audit_log WHERE action = ${action} AND entity_type = 'customer_phone' AND entity_id = ${phone} AND created_at >= now() - (${minutes} * interval '1 minute')`);
  return Number((r.rows[0] as { n: number }).n ?? 0);
}

async function customerByPhone(phone: string) {
  const [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, phone)).orderBy(desc(schema.customers.id)).limit(1);
  return c ?? null;
}

/** Sends a code when the phone belongs to a customer; the answer is the same either way (no one learns who is a customer). */
export async function requestCode(input: string, st: AccountSettings, send: (phone: string, body: string) => Promise<boolean>): Promise<{ ok: boolean; message: string }> {
  const phone = toE164(input);
  if (!phone) return { ok: false, message: "phone" };
  if ((await countSince("account.code", phone, 60)) >= MAX_SENDS_HOUR) return { ok: false, message: "wait" };
  const c = await customerByPhone(phone);
  if (c) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const body = codeWords(st, code);
    if (!body) return { ok: false, message: "off" };
    await db.insert(schema.auditLog).values({ action: "account.code", entityType: "customer_phone", entityId: phone, after: { h: codeHash(phone, code), exp: Date.now() + CODE_MINUTES * 60_000 } });
    await send(phone, body).catch(() => false);
  } else {
    await db.insert(schema.auditLog).values({ action: "account.code", entityType: "customer_phone", entityId: phone, after: { h: null, exp: 0 } });
  }
  return { ok: true, message: "sent" };
}

/** The customer id when the code is right (and not expired or over the wrong-try limit), else null. */
export async function verifyCode(input: string, code: string): Promise<number | null> {
  const phone = toE164(input);
  if (!phone || !/^\d{6}$/.test(code.trim())) return null;
  if ((await countSince("account.code_wrong", phone, 60)) >= MAX_WRONG) return null;
  const rows = (await db.execute(sql`SELECT after FROM audit_log WHERE action = 'account.code' AND entity_type = 'customer_phone' AND entity_id = ${phone} AND created_at >= now() - (${CODE_MINUTES} * interval '1 minute') ORDER BY id DESC LIMIT 3`)).rows as { after: unknown }[];
  const want = codeHash(phone, code.trim());
  const ok = rows.some((r) => {
    const a = (typeof r.after === "string" ? JSON.parse(r.after) : r.after) as { h?: string | null; exp?: number };
    return a?.h && Number(a.exp) > Date.now() && a.h.length === want.length && timingSafeEqual(Buffer.from(a.h), Buffer.from(want));
  });
  if (!ok) {
    await db.insert(schema.auditLog).values({ action: "account.code_wrong", entityType: "customer_phone", entityId: phone });
    return null;
  }
  const c = await customerByPhone(phone);
  if (!c) return null;
  await db.insert(schema.auditLog).values({ action: "account.signed_in", entityType: "customer", entityId: String(c.id) });
  return c.id;
}

/** The signed cookie value for a customer, valid 1 day. */
export function accountToken(customerId: number, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + 86_400;
  return `${customerId}.${exp}.${keyed(`account:${customerId}:${exp}`).slice(0, 32)}`;
}
export function readAccountToken(t: string | null | undefined, now = Date.now()): number | null {
  const m = /^(\d+)\.(\d+)\.([0-9a-f]{32})$/.exec(t ?? "");
  if (!m) return null;
  const id = Number(m[1]);
  const exp = Number(m[2]);
  if (exp < now / 1000) return null;
  const want = Buffer.from(keyed(`account:${id}:${exp}`).slice(0, 32));
  const got = Buffer.from(m[3]);
  return want.length === got.length && timingSafeEqual(want, got) ? id : null;
}

/** The signed-in customer's own bookings and invoices (nothing of anyone else). */
export async function accountData(customerId: number) {
  const [c] = await db.select().from(schema.customers).where(eq(schema.customers.id, customerId)).limit(1);
  if (!c) return null;
  const orders = await db.select().from(schema.orders).where(and(eq(schema.orders.customerId, customerId), inArray(schema.orders.status, ["CONFIRMED", "PENDING_PAYMENT", "NEEDS_ATTENTION", "DELIVERED", "PICKED_UP"] as never))).orderBy(desc(schema.orders.eventDate));
  const invoices = await db.select({ id: schema.bookInvoices.id, number: schema.bookInvoices.number, issueDate: schema.bookInvoices.issueDate, status: schema.bookInvoices.status }).from(schema.bookInvoices).where(eq(schema.bookInvoices.customerId, customerId)).orderBy(desc(schema.bookInvoices.issueDate));
  const { payPageLink } = await import("@/lib/rental-terms");
  const { invoiceCustomerLink } = await import("@/lib/signed-link");
  return {
    customer: { id: c.id, name: c.name, address: c.address },
    orders: orders.map((o) => {
      const due = Math.max(0, (o.totalCents ?? 0) - (o.paidCents ?? 0));
      return { id: o.id, eventDate: o.eventDate, pickupDate: o.pickupDate, status: o.status, totalCents: o.totalCents, paidCents: o.paidCents, dueCents: due, payLink: due > 0 && o.status !== "PICKED_UP" ? payPageLink(o.id) : null };
    }),
    invoices: invoices.map((i) => ({ ...i, link: invoiceCustomerLink(i.id) })),
  };
}

export async function updateAddress(customerId: number, address: string): Promise<boolean> {
  const a = address.trim().slice(0, 300);
  if (a.length < 5) return false;
  const [c] = await db.select({ address: schema.customers.address }).from(schema.customers).where(eq(schema.customers.id, customerId)).limit(1);
  if (!c) return false;
  await db.update(schema.customers).set({ address: a }).where(eq(schema.customers.id, customerId));
  await db.insert(schema.auditLog).values({ action: "account.address_changed", entityType: "customer", entityId: String(customerId), before: { address: c.address }, after: { address: a, by: "the customer on the account page" } });
  return true;
}

