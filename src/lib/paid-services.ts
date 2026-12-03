import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Books Spec (Abraham, Dec 3, 2026), Phase 0: the paid services register (D18, and the Owner authorization page part 2).
 * Books Options, "Paid Services Register": "" (today) not shown; "shown": Bookkeeping, Settings lists every service
 * with its purpose, plan, accounts, billing, price, estimated monthly and yearly cost, overage, trial end, renewal,
 * cancellation and usage, and Overview reminds the Owner 14 days before a trial ends or a service renews.
 * Approve only records the Owner's yes with the price the Owner saw; nothing here signs up, buys, renews or turns a
 * service on. Owner only.
 */
export class PaidServiceError extends Error {}
export const SERVICE_STATUS = { listed: "Listed, Not Approved", approved: "Approved by the Owner", declined: "Declined", cancelled: "Cancelled" } as const;
export type ServiceStatus = keyof typeof SERVICE_STATUS;

export async function paidServicesShown(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksPaidServices")) === "shown";
}

export async function listPaidServices() {
  return db.select().from(schema.paidServices).orderBy(asc(schema.paidServices.id));
}

const FIELDS = ["name", "purpose", "plan", "accounts", "billing", "price", "overage", "renewal", "cancellation", "usage"] as const;
export type ServiceInput = Partial<Record<(typeof FIELDS)[number], string>> & { monthlyCents?: number | null; annualCents?: number | null; trialEnds?: string | null; renewsOn?: string | null };

function clean(input: ServiceInput) {
  const out: Record<string, unknown> = {};
  for (const k of FIELDS) if (input[k] !== undefined) out[k] = String(input[k] ?? "").trim().slice(0, 300);
  for (const k of ["monthlyCents", "annualCents"] as const) {
    const v = input[k];
    if (v === undefined) continue;
    if (v !== null && (!Number.isInteger(v) || v < 0)) throw new PaidServiceError("Enter the cost as an amount like 12.50.");
    out[k] = v;
  }
  for (const k of ["trialEnds", "renewsOn"] as const) {
    const v = input[k];
    if (v === undefined) continue;
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new PaidServiceError("Enter the date like 2027-01-15.");
    out[k] = v || null;
  }
  return out;
}

const ownerOnly = (role: string | null | undefined) => {
  if (role !== "owner") throw new PaidServiceError("Only the Owner can change the paid services list.");
};

export async function savePaidService(id: number | null, input: ServiceInput, s: { role: string; userId: number | null }) {
  ownerOnly(s.role);
  const v = clean(input);
  if (id === null) {
    if (!String(v.name ?? "")) throw new PaidServiceError("Enter the service's name.");
    const [r] = await db.insert(schema.paidServices).values(v as typeof schema.paidServices.$inferInsert).returning();
    await db.insert(schema.auditLog).values({ userId: s.userId, action: "books.paid_service_added", entityType: "paid_service", entityId: String(r.id), after: v });
    return r;
  }
  const [before] = await db.select().from(schema.paidServices).where(eq(schema.paidServices.id, id));
  if (!before) throw new PaidServiceError("Service not found.");
  // a changed price or plan needs the Owner's yes again: an approval is of the price the Owner saw
  const priceChanged = ["price", "plan", "billing", "overage", "monthlyCents", "annualCents"].some((k) => k in v && (v as Record<string, unknown>)[k] !== (before as Record<string, unknown>)[k]);
  const [r] = await db.update(schema.paidServices).set({ ...v, ...(priceChanged && before.status === "approved" ? { status: "listed", decidedBy: null, decidedAt: null, priceSeen: null } : {}) }).where(eq(schema.paidServices.id, id)).returning();
  await db.insert(schema.auditLog).values({ userId: s.userId, action: "books.paid_service_changed", entityType: "paid_service", entityId: String(id), before, after: r });
  return r;
}

/** The Owner's decision. Approve records the price seen; it never signs up or turns anything on. */
export async function decidePaidService(id: number, status: ServiceStatus, s: { role: string; userId: number | null }) {
  ownerOnly(s.role);
  if (!(status in SERVICE_STATUS)) throw new PaidServiceError("Choose a decision.");
  const [before] = await db.select().from(schema.paidServices).where(eq(schema.paidServices.id, id));
  if (!before) throw new PaidServiceError("Service not found.");
  const priceSeen = [before.price, before.monthlyCents != null ? `about $${(before.monthlyCents / 100).toFixed(2)} a month` : "", before.annualCents != null ? `about $${(before.annualCents / 100).toFixed(2)} a year` : ""].filter(Boolean).join("; ");
  const [r] = await db.update(schema.paidServices).set({ status, decidedBy: s.userId, decidedAt: new Date(), priceSeen: status === "approved" ? priceSeen : null }).where(eq(schema.paidServices.id, id)).returning();
  await db.insert(schema.auditLog).values({ userId: s.userId, action: `books.paid_service_${status}`, entityType: "paid_service", entityId: String(id), before: { status: before.status }, after: { status, priceSeen: r.priceSeen } });
  return r;
}

/**
 * Website-First p9, p11 and p12 (Books plan B5, N6, N7; Dec 3, 2026): the vendor accounts the business uses today and
 * the accounting choices the documents name, added to the list in one step (Owner only). Each is added once (by name),
 * as "Listed, Not Approved", with no price: the Owner enters each price from that account's own billing page. Adding a
 * row never signs up, buys or changes anything at the vendor.
 */
export const CURRENT_VENDORS: { name: string; purpose: string; usage: string }[] = [
  { name: "Vercel", purpose: "Website and Admin hosting (in use today)", usage: "Hobby plan: 100 deployments a day; cron jobs at most once a day" },
  { name: "Neon", purpose: "Database (in use today)", usage: "" },
  { name: "Twilio", purpose: "Phone line, texts and voice (in use today)", usage: "Per minute and per text, plus phone numbers and A2P fees" },
  { name: "Resend", purpose: "Email sending (in use today)", usage: "" },
  { name: "Sola Payments", purpose: "Card payments (in use today); fees from the merchant agreement", usage: "" },
  { name: "Cloudflare", purpose: "Domain, DNS and file storage (in use today)", usage: "" },
  { name: "Google Maps", purpose: "Addresses, maps and routes (in use today)", usage: "Per request past the free monthly credit" },
  { name: "Domain renewal", purpose: "The website's domain name (in use today)", usage: "" },
  { name: "Xero", purpose: "Accounting sync (Complete Rental System A782). Not chosen; files download free today", usage: "" },
  { name: "TaxCloud", purpose: "Outside sales tax calculation or filing (Complete Rental System A783). Not chosen; the built-in sales tax report is free", usage: "" },
];

export async function addCurrentVendors(s: { role: string; userId: number | null }): Promise<string[]> {
  ownerOnly(s.role);
  const have = new Set((await listPaidServices()).map((r) => r.name.trim().toLowerCase()));
  const added: string[] = [];
  for (const v of CURRENT_VENDORS) {
    if (have.has(v.name.toLowerCase())) continue;
    await savePaidService(null, { name: v.name, purpose: v.purpose, usage: v.usage }, s);
    added.push(v.name);
  }
  return added;
}

/** Trials ending and renewals in the next `days` days (Overview reminders), only while the register is shown. */
export async function serviceReminders(today: string, days = 14): Promise<{ due: string; label: string; overdue: boolean }[]> {
  if (!(await paidServicesShown())) return [];
  const { addDaysISO } = await import("@/lib/jewish-calendar");
  const until = addDaysISO(today, days);
  const out: { due: string; label: string; overdue: boolean }[] = [];
  for (const s of await listPaidServices()) {
    if (s.status === "declined" || s.status === "cancelled") continue;
    if (s.trialEnds && s.trialEnds <= until) out.push({ due: s.trialEnds, label: `${s.name}: free trial ends; it stays off unless the Owner approves`, overdue: s.trialEnds < today });
    if (s.renewsOn && s.renewsOn <= until) out.push({ due: s.renewsOn, label: `${s.name}: renews`, overdue: s.renewsOn < today });
  }
  return out;
}
