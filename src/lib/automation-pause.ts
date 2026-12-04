/**
 * CR-B151 and CR-B19 (register proof pass, Dec 3, 2026): finer pauses next to the emergency pause (O40).
 * - One order or one customer (CR-B151, switch pausesOn, Off): automatic texts and emails for an order or a customer
 *   on the pause list are not sent (logged as paused). Texts and emails staff type themselves, and sign-in codes, still go.
 * - One service (CR-B19): pauseTexts (Twilio texts), pauseEmails (Resend emails), pauseCalendarSync (Google
 *   Calendar) and pauseWeather (weather alerts), each Off. Sign-in codes always go, so nobody is locked out.
 * Nothing is deleted or cancelled: a paused message is simply not sent, and the stop is in the Activity log.
 */
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";

export const PAUSE_LIST_KEY = "automation_pause_list";
export type PauseList = { orders: number[]; customers: number[] };
export const ORDER_PAUSED = "Not sent: automatic messages for this order are paused (Admin > Pauses).";
export const CUSTOMER_PAUSED = "Not sent: automatic messages for this customer are paused (Admin > Pauses).";
export const SERVICE_PAUSED = (what: string) => `Not sent: ${what} are paused (All Settings).`;
const CODES = new Set(["login_code", "switch_code"]);

export async function pauseList(): Promise<PauseList> {
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, PAUSE_LIST_KEY));
  const v = (row?.value ?? {}) as Partial<PauseList>;
  const ints = (a: unknown) => (Array.isArray(a) ? a.filter((n): n is number => Number.isInteger(n)) : []);
  return { orders: ints(v.orders), customers: ints(v.customers) };
}

/** Put one order or customer on the pause list, or take it off. Writes the Activity log. */
export async function setPaused(kind: "order" | "customer", id: number, paused: boolean, by: { userId: number | null }) {
  const l = await pauseList();
  const key = kind === "order" ? "orders" : "customers";
  const set = new Set(l[key]);
  if (paused) set.add(id);
  else set.delete(id);
  const value = { ...l, [key]: [...set].sort((a, b) => a - b) };
  await db.insert(schema.appSettings).values({ key: PAUSE_LIST_KEY, value, updatedBy: by.userId }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date(), updatedBy: by.userId } });
  await db.insert(schema.auditLog).values({ userId: by.userId, action: paused ? "pause.on" : "pause.off", entityType: kind, entityId: String(id) });
}

/** Why a text may not go (null = it may). Staff-typed texts and codes are never held by the order or customer list. */
export async function textPaused(x: { event?: string | null; orderId?: number | null; customerId?: number | null }): Promise<string | null> {
  if (CODES.has(String(x.event))) return null;
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (st.pauseTexts === true) return SERVICE_PAUSED("texts");
  if (st.pausesOn !== true || x.event === "staff_reply") return null;
  const l = await pauseList();
  if (x.orderId && l.orders.includes(x.orderId)) return ORDER_PAUSED;
  if (x.customerId && l.customers.includes(x.customerId)) return CUSTOMER_PAUSED;
  return null;
}

/** Why an email may not go (null = it may). Staff-typed emails (record: false) and codes are never held by the lists. */
export async function emailPaused(x: { to: string; kind?: string; staffTyped?: boolean }): Promise<string | null> {
  if (x.kind === "code") return null;
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (st.pauseEmails === true && x.kind !== "backup") return SERVICE_PAUSED("emails");
  if (st.pausesOn !== true || x.staffTyped || x.kind === "backup") return null;
  const l = await pauseList();
  if (!l.customers.length) return null;
  const rows = await db.select({ id: schema.customers.id, email: schema.customers.email }).from(schema.customers).where(sql`lower(trim(${schema.customers.email})) = ${x.to.trim().toLowerCase()}`); // audit (Dec 4): any capitals
  return rows.some((r) => l.customers.includes(r.id)) ? CUSTOMER_PAUSED : null;
}
