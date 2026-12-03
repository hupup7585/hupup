import { and, eq, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { toE164 } from "@/lib/phone";

/*
 * OT-12 (deep check, Dec 3, 2026): where the JOIN invite goes with the catalog text (catalogJoinInvite).
 * "none" (default, today): no invite with the catalog. "appended": the approved invite words at the end of the first
 * catalog text. "separate": the invite as its own text after the catalog. "after_order": nothing with the catalog (the
 * JOIN invitation on Campaigns, joinInviteOn, covers invites after an order). Words: the approved invite text (Campaigns,
 * joinInviteText; Dec 1, 2026). Once per number, ever; never to a number that sent STOP, joined, declined promotions
 * or already got a JOIN invite.
 */
export const CATALOG_INVITE_ACTION = "join_invite.catalog";
export type CatalogInviteMode = "none" | "appended" | "separate" | "appended_and_order" | "separate_and_order" | "after_order";
const MODES: CatalogInviteMode[] = ["none", "appended", "separate", "appended_and_order", "separate_and_order", "after_order"];

export function catalogInviteMode(v: unknown): CatalogInviteMode {
  return MODES.includes(v as CatalogInviteMode) ? (v as CatalogInviteMode) : "none";
}

/** Addendum: "appended_and_order" / "separate_and_order" also turn on the JOIN invitation after an order (Campaigns). */
export const withOrderInvite = (m: CatalogInviteMode) => m === "appended_and_order" || m === "separate_and_order";

/** May this number get the invite with the catalog? */
export async function catalogInviteEligible(phone: string): Promise<boolean> {
  const people = await db.select({ smsOptOut: schema.customers.smsOptOut, marketingOptIn: schema.customers.marketingOptIn }).from(schema.customers).where(eq(schema.customers.phone, phone));
  if (people.some((c) => c.smsOptOut || c.marketingOptIn)) return false;
  const { JOIN_INVITE_EVENT } = await import("@/lib/join-invite");
  const [invited] = await db.select({ id: schema.messages.id }).from(schema.messages).where(and(or(eq(schema.messages.contactPhone, phone), eq(schema.messages.toNumber, phone)), eq(schema.messages.event, JOIN_INVITE_EVENT))).limit(1);
  if (invited) return false;
  const [withCatalog] = await db.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(eq(schema.auditLog.action, CATALOG_INVITE_ACTION), eq(schema.auditLog.entityId, phone))).limit(1);
  if (withCatalog) return false;
  const [decision] = await db.select({ id: schema.smsConsents.id }).from(schema.smsConsents).where(and(eq(schema.smsConsents.phone, phone), eq(schema.smsConsents.scope, "marketing"))).limit(1);
  return !decision;
}

/** The invite for this catalog text, or null (mode none / after_order, or the number may not get it). */
export async function catalogInvite(phoneIn: string | undefined, channel?: import("@/lib/setting-scope").Channel): Promise<{ mode: "appended" | "separate"; words: string; phone: string } | null> {
  const phone = toE164(phoneIn) ?? phoneIn; // one format, so "once per number" holds whichever way the number came in
  if (!phone) return null;
  const { settingHere } = await import("@/lib/setting-scope");
  const chosen = catalogInviteMode(await settingHere("catalogJoinInvite", { channel }));
  const mode = chosen === "appended" || chosen === "appended_and_order" ? "appended" : chosen === "separate" || chosen === "separate_and_order" ? "separate" : null;
  if (!mode) return null;
  if (!(await catalogInviteEligible(phone))) return null;
  // the Owner's own invite words once approved (blank = the approved invite on Campaigns)
  const { getSettings } = await import("@/lib/settings");
  const own = String((await getSettings()).catalogJoinInviteWords ?? "").trim();
  const { joinInviteTemplate, joinInviteText } = await import("@/lib/join-invite");
  return { mode, words: own || joinInviteText(await joinInviteTemplate()), phone };
}

/** Saved once the invite went out, so the number never gets it again. */
export async function markCatalogInvite(phone: string, mode: string): Promise<void> {
  await db.insert(schema.auditLog).values({ action: CATALOG_INVITE_ACTION, entityType: "phone", entityId: phone, after: { mode } });
}
