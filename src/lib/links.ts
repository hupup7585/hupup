import QRCode from "qrcode";
import { randomBytes } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan, Abraham's list of Dec 3, 2026 (Admin, marketing), each behind its own switch (all Off = today). Free; no
 * outside service. Owner only. Nothing is sent.
 * - A513 shortLinksOn: our own short links, <site>/l/<code>, each sending the visitor on to a saved address on our own
 *   website or on a website the Owner approved (shortLinkHosts), with a click count (staff_entries "msg_short_link").
 *   The public /l/ route only ever sends visitors to a saved link; anything else is page not found.
 * - A539 trackingLinksOn: a link to our website with campaign tags (source, medium, campaign) and its square barcode
 *   picture for flyers (staff_entries "mkt_tracking_link"); a short link can be made for it too.
 */
type St = Record<string, unknown> | null | undefined;
type Who = { userId: number | null; role: string };
export const shortLinksOn = (st: St) => st?.shortLinksOn === true;
export const trackingLinksOn = (st: St) => st?.trackingLinksOn === true;
export class LinkError extends Error {}

const hostOf = (u: string) => new URL(u).hostname.toLowerCase().replace(/^www\./, "");

/** Our own website's host and the Owner's approved websites (one a line). */
export function allowedHosts(st: St, siteUrl: string): string[] {
  const extra = String(st?.shortLinkHosts ?? "").split(/\r?\n/).map((h) => h.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "")).filter((h) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(h));
  return [hostOf(siteUrl), ...extra];
}

/** The address checked: https (or our own site's address), no sign-in details, on an allowed host. */
export function checkTarget(raw: string, st: St, siteUrl: string): string {
  let u: URL;
  try {
    u = new URL(String(raw ?? "").trim());
  } catch {
    throw new LinkError("Enter the full address, starting with https://");
  }
  const own = hostOf(siteUrl);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && hostOf(u.href) === own)) throw new LinkError("The address must start with https://");
  if (u.username || u.password) throw new LinkError("That address can't be used.");
  const h = hostOf(u.href);
  if (!allowedHosts(st, siteUrl).some((a) => h === a || h.endsWith(`.${a}`))) throw new LinkError("Only pages on our own website or an approved website (Settings: Short Links, Other Approved Websites).");
  if (u.href.length > 1000) throw new LinkError("That address is too long.");
  return u.href;
}

const CODE = /^[a-zA-Z0-9]{4,12}$/;
const ALPHA = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function newCode(len = 6): string {
  const b = randomBytes(len);
  return [...b].map((x) => ALPHA[x % ALPHA.length]).join("");
}

const linkRow = (code: string) =>
  db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "msg_short_link"), eq(schema.staffEntries.status, "open"), sql`${schema.staffEntries.data}->>'code' = ${code}`)).limit(1);

/** A513: make a short link (Owner). record: staff_entries "msg_short_link" and auditLog "links.short_made". */
export async function makeShortLink(target: string, label: string, st: St, siteUrl: string, who: Who, code = newCode()): Promise<{ id: number; code: string }> {
  if (who.role !== "owner") throw new LinkError("Only the Owner can make links.");
  const href = checkTarget(target, st, siteUrl);
  if (!CODE.test(code)) throw new LinkError("The short code is letters and numbers, 4 to 12 long.");
  if ((await linkRow(code)).length) throw new LinkError("That short code is taken. Try again.");
  const name = String(label ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (/[<>]/.test(name)) throw new LinkError("Plain words only (no < or >).");
  const [r] = await db.insert(schema.staffEntries).values({ kind: "msg_short_link", userId: who.userId, data: { code, target: href, label: name, clicks: 0 } } as typeof schema.staffEntries.$inferInsert).returning({ id: schema.staffEntries.id });
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "links.short_made", entityType: "staff_entry", entityId: String(r.id), after: { code, target: href, label: name } });
  return { id: r.id, code };
}

/** A513: the public side. The saved address for a code (counting the click), or null. Only saved links; checked again. */
export async function openShortLink(code: string, st: St, siteUrl: string): Promise<string | null> {
  if (!shortLinksOn(st) || !CODE.test(code)) return null;
  const [r] = await linkRow(code);
  if (!r) return null;
  let href: string;
  try {
    href = checkTarget(String(r.data.target ?? ""), st, siteUrl);
  } catch {
    return null; // a website taken off the approved list no longer receives visitors
  }
  await db.update(schema.staffEntries).set({ data: sql`jsonb_set(${schema.staffEntries.data}, '{clicks}', to_jsonb(coalesce((${schema.staffEntries.data}->>'clicks')::int, 0) + 1))` }).where(eq(schema.staffEntries.id, r.id));
  return href;
}

export async function shortLinks(limit = 200) {
  return db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "msg_short_link"), eq(schema.staffEntries.status, "open"))).orderBy(desc(schema.staffEntries.createdAt)).limit(limit);
}

/* ---------------- A539 tracking links ---------------- */

const TAG = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const tag = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, "_");

/** The page address with utm_source, utm_medium and utm_campaign added (the names Google Analytics reads). */
export function trackingUrl(page: string, t: { source: string; medium: string; campaign: string; content?: string }): string {
  const u = new URL(page);
  const parts: Record<string, string> = { utm_source: tag(t.source), utm_medium: tag(t.medium), utm_campaign: tag(t.campaign) };
  // Admin (Dec 4, 2026, from Other's handover): an optional fourth tag, utm_content, tells two versions of one campaign apart
  if (tag(t.content)) parts.utm_content = tag(t.content);
  for (const [k, v] of Object.entries(parts)) {
    if (!TAG.test(v)) throw new LinkError("Each tag is one or more words of letters and numbers (up to 40).");
    u.searchParams.set(k, v);
  }
  return u.href;
}

/** The square barcode picture (an SVG drawing) of an address. */
export const squareBarcodeSvg = (href: string) => QRCode.toString(href, { type: "svg", errorCorrectionLevel: "M", margin: 1 });

/** A539: make and keep a tracking link (Owner), with a short link too when asked and short links are On. record: staff_entries "mkt_tracking_link" and auditLog "links.tracking_made". */
export async function makeTrackingLink(input: { page: string; source: string; medium: string; campaign: string; content?: string; short?: boolean }, st: St, siteUrl: string, who: Who) {
  if (who.role !== "owner") throw new LinkError("Only the Owner can make links.");
  const page = checkTarget(input.page, st, siteUrl);
  if (hostOf(page) !== hostOf(siteUrl)) throw new LinkError("A tracking link goes to a page on our own website.");
  const href = trackingUrl(page, input);
  const short = input.short && shortLinksOn(st) ? (await makeShortLink(href, `Tracking: ${tag(input.campaign)}`, st, siteUrl, who)).code : null;
  const data = { href, short };
  const [r] = await db.insert(schema.staffEntries).values({ kind: "mkt_tracking_link", userId: who.userId, data } as typeof schema.staffEntries.$inferInsert).returning({ id: schema.staffEntries.id });
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "links.tracking_made", entityType: "staff_entry", entityId: String(r.id), after: data });
  return { id: r.id, href, short };
}

export async function trackingLinks(limit = 100) {
  return db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "mkt_tracking_link"), eq(schema.staffEntries.status, "open"))).orderBy(desc(schema.staffEntries.createdAt)).limit(limit);
}
