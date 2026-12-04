import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Payments, Abraham's approved list (Dec 3, 2026, 2:52 PM ET): A63 named payment policies, A68 rename and delete them,
 * A67 a standing policy per customer, A73 net terms per customer (booked without payment, due a number of days after
 * the event), A60 the deposit waived for a regular customer. Complete Rental System p9 (CR-B65).
 *
 * Admin switch paymentPoliciesOn (Payments), Off by default: today nothing here is used (no list, no customer policy,
 * no button). The list is Admin's paymentPolicies (a JSON list edited on Payments > More Payment Tools). A policy only
 * works out amounts and dates and lets staff confirm an order on it (through the usual Confirm, with its checks and a
 * reason in Status History). Nothing here charges, refunds or messages anyone.
 */
type S = Record<string, unknown>;
const on = (v: unknown) => v === true || v === "true";

export const POLICY_KINDS = ["percent", "amount", "none", "net"] as const;
export type PolicyKind = (typeof POLICY_KINDS)[number];
/** percent: value is the percent (1 to 100); amount: value is cents; none: the deposit is waived (A60); net: pay later (A73). */
export type PaymentPolicy = { id: string; name: string; kind: PolicyKind; value: number; daysBefore: number; netDays: number };

export const POLICY_KIND_LABEL: Record<PolicyKind, string> = {
  percent: "Deposit as a Percent",
  amount: "Deposit as a Set Amount",
  none: "No Deposit (Waived)",
  net: "Net Terms (Pay After the Event)",
};

export const MAX_POLICIES = 30;

export function policiesOn(s: S): boolean {
  return on(s.paymentPoliciesOn);
}

const int = (v: unknown, lo: number, hi: number): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n >= lo && n <= hi ? n : null;
};

/** One policy, checked; null when something is wrong (a bad row is left out, never guessed). */
export function cleanPolicy(raw: unknown): PaymentPolicy | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = String(r.id ?? "").trim();
  const name = String(r.name ?? "").trim().replace(/\s+/g, " ");
  const kind = String(r.kind ?? "") as PolicyKind;
  if (!/^[a-z0-9-]{1,40}$/.test(id) || !name || name.length > 60 || /[<>]/.test(name) || !POLICY_KINDS.includes(kind)) return null;
  const value = kind === "percent" ? int(r.value, 1, 100) : kind === "amount" ? int(r.value, 1, 10_000_000) : 0;
  const daysBefore = int(r.daysBefore ?? 0, 0, 60);
  const netDays = kind === "net" ? int(r.netDays ?? 30, 0, 120) : 0;
  if (value === null || daysBefore === null || netDays === null) return null;
  return { id, name, kind, value, daysBefore, netDays };
}

/** Admin's list (a JSON list or the stored value); unknown or broken rows are left out; ids are unique. */
export function parsePolicies(raw: unknown): PaymentPolicy[] {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = v.trim() ? JSON.parse(v) : [];
    } catch {
      return [];
    }
  }
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: PaymentPolicy[] = [];
  for (const r of v) {
    const p = cleanPolicy(r);
    if (p && !seen.has(p.id) && out.length < MAX_POLICIES) {
      seen.add(p.id);
      out.push(p);
    }
  }
  return out;
}

/** The All Settings rule for the stored list: null = fine, else what is wrong. */
export function policiesRule(v: string): string | null {
  if (!v.trim()) return null;
  let a: unknown;
  try {
    a = JSON.parse(v);
  } catch {
    return "The list is not readable. Edit it on Payments > More Payment Tools.";
  }
  if (!Array.isArray(a)) return "The list is not readable. Edit it on Payments > More Payment Tools.";
  if (a.length > MAX_POLICIES) return `At most ${MAX_POLICIES} payment policies.`;
  const ok = parsePolicies(a);
  if (ok.length !== a.length) return "One policy has a wrong name, kind or number, or a repeated id. Edit it on Payments > More Payment Tools.";
  return null;
}

export function policyById(s: S, id: string | null | undefined): PaymentPolicy | null {
  if (!id) return null;
  return parsePolicies(s.paymentPolicies).find((p) => p.id === id) ?? null;
}

const addDays = (iso: string, d: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);

export type PolicyTerms = {
  /** what confirms the order now (0 = may be confirmed without payment) */
  depositCents: number;
  /** the day the rest is due */
  balanceDueDate: string;
  /** a waived deposit or net terms: staff may confirm with nothing paid */
  confirmWithoutPayment: boolean;
  line: string;
};

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

/** A63/A73/A60: what a policy asks for on an order of this total and event day. */
export function policyTerms(p: PaymentPolicy, totalCents: number, eventDate: string): PolicyTerms {
  const total = Math.max(0, Math.round(totalCents));
  if (p.kind === "net") {
    const due = addDays(eventDate, p.netDays);
    return { depositCents: 0, balanceDueDate: due, confirmWithoutPayment: true, line: `${p.name}: nothing due to book; ${usd(total)} due by ${due} (${p.netDays} days after the event).` };
  }
  const due = addDays(eventDate, -p.daysBefore);
  if (p.kind === "none") return { depositCents: 0, balanceDueDate: due, confirmWithoutPayment: true, line: `${p.name}: no deposit; ${usd(total)} due by ${due}.` };
  const dep = total <= 0 ? 0 : Math.max(1, Math.min(total, p.kind === "percent" ? Math.round((total * p.value) / 100) : p.value));
  return { depositCents: dep, balanceDueDate: due, confirmWithoutPayment: false, line: `${p.name}: ${usd(dep)} to book; ${usd(total - dep)} due by ${due}.` };
}

type By = { userId: number | null; name: string; role: string };

async function saveList(list: PaymentPolicy[], by: By, what: string, before: unknown) {
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("paymentPolicies" as never, JSON.stringify(list) as never);
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "settings.payment_policies", entityType: "setting", entityId: "paymentPolicies", before: { list: before }, after: { list, what, by: by.name } });
}

async function current(): Promise<{ st: S; list: PaymentPolicy[] }> {
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as S;
  return { st, list: parsePolicies(st.paymentPolicies) };
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "policy";

/** A63: add a policy (Owner only, checked by the caller). */
export async function addPolicy(input: { name: string; kind: string; value?: number; daysBefore?: number; netDays?: number }, by: By): Promise<{ ok: boolean; message: string }> {
  const { list } = await current();
  if (list.length >= MAX_POLICIES) return { ok: false, message: `At most ${MAX_POLICIES} payment policies.` };
  let id = slug(String(input.name ?? ""));
  for (let n = 2; list.some((p) => p.id === id); n++) id = `${slug(String(input.name ?? ""))}-${n}`;
  const p = cleanPolicy({ ...input, id });
  if (!p) return { ok: false, message: "Check the policy: a name (up to 60 characters, no < or >), its kind, and its numbers (percent 1 to 100, days 0 to 60, net days 0 to 120)." };
  if (list.some((x) => x.name.toLowerCase() === p.name.toLowerCase())) return { ok: false, message: "A policy with this name already exists." };
  await saveList([...list, p], by, `added ${p.name}`, list);
  return { ok: true, message: `Payment policy added: ${p.name}.` };
}

/** A68: rename a policy (its id stays, so customers keep it). */
export async function renamePolicy(id: string, name: string, by: By): Promise<{ ok: boolean; message: string }> {
  const { list } = await current();
  const p = list.find((x) => x.id === id);
  if (!p) return { ok: false, message: "This policy was not found." };
  const next = cleanPolicy({ ...p, name });
  if (!next) return { ok: false, message: "Enter a name of up to 60 characters, without < or >." };
  if (list.some((x) => x.id !== id && x.name.toLowerCase() === next.name.toLowerCase())) return { ok: false, message: "A policy with this name already exists." };
  await saveList(list.map((x) => (x.id === id ? next : x)), by, `renamed ${p.name} to ${next.name}`, list);
  return { ok: true, message: `Renamed to ${next.name}.` };
}

export async function customersOnPolicy(id: string): Promise<number> {
  const r = (await db.execute(sql`SELECT COUNT(*)::int AS n FROM customers WHERE payment_policy_id = ${id}`)).rows[0] as { n?: number } | undefined;
  return Number(r?.n ?? 0);
}

/** A68: delete a policy from the list; refused while a customer still has it (take it off them first). */
export async function deletePolicy(id: string, by: By): Promise<{ ok: boolean; message: string }> {
  const { list } = await current();
  const p = list.find((x) => x.id === id);
  if (!p) return { ok: false, message: "This policy was not found." };
  const n = await customersOnPolicy(id);
  if (n > 0) return { ok: false, message: `Not deleted: ${n} customer${n === 1 ? " has" : "s have"} this policy. Give them another policy (or none) first.` };
  await saveList(list.filter((x) => x.id !== id), by, `deleted ${p.name}`, list);
  return { ok: true, message: `Deleted ${p.name}.` };
}

/** A67/A73/A60: a customer's standing policy (null = none, as today). */
export async function setCustomerPolicy(customerId: number, policyId: string | null, by: By): Promise<{ ok: boolean; message: string }> {
  const { st } = await current();
  const p = policyId ? policyById(st, policyId) : null;
  if (policyId && !p) return { ok: false, message: "Choose a policy from the list." };
  const [c] = await db.select({ id: schema.customers.id, was: schema.customers.paymentPolicyId, name: schema.customers.name }).from(schema.customers).where(eq(schema.customers.id, customerId)).limit(1);
  if (!c) return { ok: false, message: "Customer not found." };
  await db.update(schema.customers).set({ paymentPolicyId: p ? p.id : null }).where(eq(schema.customers.id, customerId));
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "customer.payment_policy", entityType: "customer", entityId: String(customerId), before: { policyId: c.was }, after: { policyId: p?.id ?? null, name: p?.name ?? null, by: by.name } });
  return { ok: true, message: p ? `${c.name ?? "The customer"} now has ${p.name}.` : `${c.name ?? "The customer"} has no payment policy now.` };
}

/** The order's customer's policy and its terms, or null (switch Off, no customer, or no policy). */
export async function orderPolicy(orderId: number): Promise<{ policy: PaymentPolicy; terms: PolicyTerms; customerId: number } | null> {
  const { st } = await current();
  if (!policiesOn(st)) return null;
  const r = (await db.execute(sql`SELECT o.customer_id, o.event_date::text AS event_date, COALESCE(o.total_cents, o.subtotal_cents) AS total, c.payment_policy_id, o.payment_policy_id AS order_policy_id FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.id = ${orderId}`)).rows[0] as { customer_id: number | null; event_date: string; total: number; payment_policy_id: string | null; order_policy_id: string | null } | undefined;
  if (!r?.customer_id) return null;
  // Payments A65 (paymentPolicyPerOrderOn, Off = as today): the order's own policy comes before the customer's
  const own = on(st.paymentPolicyPerOrderOn) ? policyById(st, r.order_policy_id) : null;
  const policy = own ?? policyById(st, r.payment_policy_id);
  if (!policy) return null;
  return { policy, terms: policyTerms(policy, Number(r.total), r.event_date), customerId: r.customer_id };
}
