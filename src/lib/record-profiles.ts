import { and, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Main proof part 1 (Dec 3, 2026), Complete Rental p5 §4: the customer, organization and venue fields the documents
 * list that were not built yet. Staff only; nothing here is shown to a customer, sent, charged or booked.
 *
 * - CR-B25, switch customerProfileExtrasOn: a customer's billing address. (Tags, referred by and blocked with a reason
 *   are Admin's customerTagsOn, customerReferralOn and customerBlockOn in src/lib/customer-profile.ts; Main's copies
 *   were removed in the Main proof + Admin merge so each is built once.)
 * - CR-B26, switch orgBillingDetailsOn: an organization's purchase order details (a purchase order is required, its
 *   number and notes) and consolidated billing (this customer's bills go to another customer, for example a school
 *   to its district; the district's page lists the customers it is billed for).
 * - CR-B27, switch venueDetailsOn: a venue's access instructions, map pin, permit requirement and notes, surface and
 *   power. A venue is one of the customer's saved addresses (customer_contacts, kind "address"; CR-3).
 *
 * All three are Off by default (today: none of this is shown or saved). Saved profiles are kept when a switch is
 * turned off. Each save is in the activity log with before and after. One row per customer or venue in
 * record_profiles (migration 0191).
 */

export const customerProfileExtrasOn = (s: Record<string, unknown>) => s.customerProfileExtrasOn === true || s.customerProfileExtrasOn === "true";
export const orgBillingDetailsOn = (s: Record<string, unknown>) => s.orgBillingDetailsOn === true || s.orgBillingDetailsOn === "true";
export const venueDetailsOn = (s: Record<string, unknown>) => s.venueDetailsOn === true || s.venueDetailsOn === "true";

export class ProfileError extends Error {}

export type CustomerExtras = { billingAddress: string };
export type OrgBilling = { poRequired: boolean; poNumber: string; poNotes: string; billToCustomerId: number | null };
export type VenueDetails = { accessInstructions: string; mapPin: string; permitRequired: boolean; permitNotes: string; surface: string; power: string };

const SHORT = 120;
const LONG = 500;

const text = (v: unknown, max: number, what: string): string => {
  const t = String(v ?? "").replace(/\s+/g, " ").trim();
  if (t.length > max) throw new ProfileError(`${what} can be at most ${max} characters.`);
  return t;
};
const yes = (v: unknown) => v === true || v === "true" || v === "on" || v === "yes";

/** A map pin: "41.3412, -74.1682" (latitude, longitude). Empty is allowed. */
export function parseMapPin(raw: unknown): string {
  const t = String(raw ?? "").trim();
  if (!t) return "";
  const m = /^(-?\d{1,2}(?:\.\d{1,7})?)\s*,\s*(-?\d{1,3}(?:\.\d{1,7})?)$/.exec(t);
  if (!m || Math.abs(Number(m[1])) > 90 || Math.abs(Number(m[2])) > 180) throw new ProfileError("Write the map pin as latitude, longitude, for example 41.3412, -74.1682.");
  return `${Number(m[1])}, ${Number(m[2])}`;
}

async function profileData(type: "customer" | "venue", id: number): Promise<Record<string, unknown>> {
  const [r] = await db.select({ d: schema.recordProfiles.data }).from(schema.recordProfiles).where(and(eq(schema.recordProfiles.entityType, type), eq(schema.recordProfiles.entityId, id))).limit(1);
  return (r?.d ?? {}) as Record<string, unknown>;
}

/** Merges `part` into the profile in one step, with the activity log row (before and after). */
async function savePart(type: "customer" | "venue", id: number, part: Record<string, unknown>, userId: number | null, action: string, entity: { type: string; id: number }) {
  await db.transaction(async (tx) => {
    const [had] = await tx.select().from(schema.recordProfiles).where(and(eq(schema.recordProfiles.entityType, type), eq(schema.recordProfiles.entityId, id))).limit(1).for("update");
    const before = (had?.data ?? {}) as Record<string, unknown>;
    const after = { ...before, ...part };
    await tx
      .insert(schema.recordProfiles)
      .values({ entityType: type, entityId: id, data: after, updatedBy: userId })
      .onConflictDoUpdate({ target: [schema.recordProfiles.entityType, schema.recordProfiles.entityId], set: { data: after, updatedBy: userId, updatedAt: sql`now()` } });
    await tx.insert(schema.auditLog).values({ userId, action, entityType: entity.type, entityId: String(entity.id), before: Object.fromEntries(Object.keys(part).map((k) => [k, before[k] ?? null])), after: part });
  });
}

async function customerExists(id: number) {
  const [c] = await db.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.id, id)).limit(1);
  return Boolean(c);
}

export async function customerExtras(customerId: number): Promise<CustomerExtras> {
  const d = await profileData("customer", customerId);
  return { billingAddress: String(d.billingAddress ?? "") };
}

/** CR-B25. Refused while customerProfileExtrasOn is off. */
export async function saveCustomerExtras(customerId: number, input: { billingAddress?: unknown }, userId: number | null, s: Record<string, unknown>): Promise<CustomerExtras> {
  if (!customerProfileExtrasOn(s)) throw new ProfileError("The billing address is turned off in Settings.");
  if (!(await customerExists(customerId))) throw new ProfileError("Customer not found.");
  const billingAddress = text(input.billingAddress, 200, "The billing address");
  await savePart("customer", customerId, { billingAddress }, userId, "customer.profile_saved", { type: "customer", id: customerId });
  return customerExtras(customerId);
}

export async function orgBilling(customerId: number): Promise<OrgBilling> {
  const d = await profileData("customer", customerId);
  return { poRequired: d.poRequired === true, poNumber: String(d.poNumber ?? ""), poNotes: String(d.poNotes ?? ""), billToCustomerId: typeof d.billToCustomerId === "number" ? d.billToCustomerId : null };
}

/** CR-B26. Refused while orgBillingDetailsOn is off. The bill-to customer must exist, not be this one, and not bill to another customer itself (one level, so a loop is impossible). */
export async function saveOrgBilling(customerId: number, input: { poRequired?: unknown; poNumber?: unknown; poNotes?: unknown; billToCustomerId?: unknown }, userId: number | null, s: Record<string, unknown>): Promise<OrgBilling> {
  if (!orgBillingDetailsOn(s)) throw new ProfileError("Purchase order details and consolidated billing are turned off in Settings.");
  if (!(await customerExists(customerId))) throw new ProfileError("Customer not found.");
  const poNumber = text(input.poNumber, 40, "The purchase order number");
  const poNotes = text(input.poNotes, SHORT, "The purchase order notes");
  const raw = String(input.billToCustomerId ?? "").trim().replace(/^#/, "");
  let billToCustomerId: number | null = null;
  if (raw) {
    if (!/^\d{1,9}$/.test(raw)) throw new ProfileError("Write the bill-to customer's number.");
    billToCustomerId = Number(raw);
    if (billToCustomerId === customerId) throw new ProfileError("A customer can't be billed to itself.");
    if (!(await customerExists(billToCustomerId))) throw new ProfileError("The bill-to customer was not found.");
    if ((await orgBilling(billToCustomerId)).billToCustomerId) throw new ProfileError("That customer's own bills go to another customer. Choose the customer at the top.");
    if ((await billedFor(customerId)).length) throw new ProfileError("Other customers are billed to this customer, so its own bills can't go to another customer.");
  }
  await savePart("customer", customerId, { poRequired: yes(input.poRequired), poNumber, poNotes, billToCustomerId }, userId, "customer.billing_saved", { type: "customer", id: customerId });
  return orgBilling(customerId);
}

/** Consolidated billing: the customers whose bills go to this customer, by id. */
export async function billedFor(customerId: number): Promise<{ id: number; name: string | null }[]> {
  const r = await db.execute(sql`SELECT c.id, c.name FROM record_profiles p JOIN customers c ON c.id = p.entity_id
    WHERE p.entity_type = 'customer' AND (p.data->>'billToCustomerId') = ${String(customerId)} ORDER BY c.id`);
  return (r.rows as { id: number; name: string | null }[]).map((x) => ({ id: Number(x.id), name: x.name }));
}

export async function venueDetails(contactId: number): Promise<VenueDetails> {
  const d = await profileData("venue", contactId);
  return { accessInstructions: String(d.accessInstructions ?? ""), mapPin: String(d.mapPin ?? ""), permitRequired: d.permitRequired === true, permitNotes: String(d.permitNotes ?? ""), surface: String(d.surface ?? ""), power: String(d.power ?? "") };
}

/** CR-B27. Refused while venueDetailsOn is off, or when the venue is not a saved address of this customer. */
export async function saveVenueDetails(customerId: number, contactId: number, input: Partial<Record<keyof VenueDetails, unknown>>, userId: number | null, s: Record<string, unknown>): Promise<VenueDetails> {
  if (!venueDetailsOn(s)) throw new ProfileError("Venue details are turned off in Settings.");
  const [v] = await db
    .select({ id: schema.customerContacts.id })
    .from(schema.customerContacts)
    .where(and(eq(schema.customerContacts.id, contactId), eq(schema.customerContacts.customerId, customerId), eq(schema.customerContacts.kind, "address"), isNull(schema.customerContacts.removedAt)))
    .limit(1);
  if (!v) throw new ProfileError("That venue is not one of this customer's saved addresses.");
  const part: VenueDetails = {
    accessInstructions: text(input.accessInstructions, LONG, "The access instructions"),
    mapPin: parseMapPin(input.mapPin),
    permitRequired: yes(input.permitRequired),
    permitNotes: text(input.permitNotes, SHORT, "The permit notes"),
    surface: text(input.surface, 60, "The surface"),
    power: text(input.power, SHORT, "The power notes"),
  };
  await savePart("venue", contactId, part, userId, "customer.venue_details_saved", { type: "customer", id: customerId });
  return venueDetails(contactId);
}
