/**
 * A539 (msg-other, Dec 3, 2026): campaign links for flyers, texts and emails. The Owner builds a link to one of our
 * own pages with UTM tags (so visits show which flyer or campaign they came from), gets a QR code for it, and can save
 * a short link (hupupattractions.com/go/<code>). Behind the Owner's switch campaignLinksOn (Off by default): while Off
 * the page shows nothing to build and every /go link answers "not found". Free: the QR code is made on our server
 * (the qrcode package), nothing is sent anywhere. Links only ever point to our own website.
 */
import { eq } from "drizzle-orm";
import QRCode from "qrcode";
import { db, schema } from "@/lib/db";
import { config } from "@/lib/config";
import { getSettings } from "@/lib/settings";

export const SHORT_LINKS_KEY = "campaign_short_links";
export const SHORT_LINKS_MAX = 200;
export const SHORT_CODE_RE = /^[a-z0-9][a-z0-9-]{0,30}[a-z0-9]$/;
export type ShortLink = { code: string; url: string; createdAt: string; by: string; off?: boolean };
export type UtmInput = { path: string; source: string; medium: string; campaign: string; content?: string };
export const LINK_ERRORS = { path: "Choose one of our own pages (starts with /).", tags: "Fill in Source, Medium and Campaign.", code: "A short code is 2 to 32 small letters, numbers or dashes.", taken: "That short code is already used.", full: "The short-link list is full." } as const;

export async function campaignLinksOn(): Promise<boolean> {
  return (await getSettings()).campaignLinksOn === true;
}

/** A tag value: small letters, numbers and dashes (spaces become dashes), up to 60 characters. */
export const tag = (v: string | undefined) => (v ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

/** Only a path on our own website: one leading slash, no other host, no scheme. */
export function ownPath(p: string): string | null {
  const s = (p ?? "").trim();
  if (!s.startsWith("/") || s.startsWith("//") || s.includes("\\") || /\s/.test(s) || s.length > 300) return null;
  try {
    const u = new URL(s, "https://x.invalid");
    return u.host === "x.invalid" ? `${u.pathname}${u.search}` : null;
  } catch {
    return null;
  }
}

/** The full link with UTM tags, or an error key. */
export function utmUrl(i: UtmInput, base = config.siteUrl()): { url: string } | { error: keyof typeof LINK_ERRORS } {
  const path = ownPath(i.path);
  if (!path) return { error: "path" };
  const [source, medium, campaign, content] = [tag(i.source), tag(i.medium), tag(i.campaign), tag(i.content)];
  if (!source || !medium || !campaign) return { error: "tags" };
  const u = new URL(path, `${base}/`);
  u.searchParams.set("utm_source", source);
  u.searchParams.set("utm_medium", medium);
  u.searchParams.set("utm_campaign", campaign);
  if (content) u.searchParams.set("utm_content", content);
  return { url: u.toString() };
}

/** True when the link points to our own website (checked when saved and again before every redirect). */
export function isOwnSite(url: string, base = config.siteUrl()): boolean {
  try {
    return new URL(url).origin === new URL(base).origin;
  } catch {
    return false;
  }
}

/** A QR code for the link, as an SVG picture (made here, nothing is sent anywhere). */
export async function qrSvg(url: string): Promise<string> {
  return QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 2, color: { dark: "#1f2a44", light: "#ffffff" } });
}

export async function listShortLinks(): Promise<ShortLink[]> {
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, SHORT_LINKS_KEY));
  return Array.isArray(row?.value) ? (row!.value as ShortLink[]) : [];
}

async function saveList(list: ShortLink[], userId: number | null) {
  await db.insert(schema.appSettings).values({ key: SHORT_LINKS_KEY, value: list, updatedBy: userId }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value: list, updatedAt: new Date(), updatedBy: userId } });
}

/** Save a short link to one of our pages. Never changes a code already used. */
export async function addShortLink(code: string, url: string, by: { userId: number | null; name: string }): Promise<{ ok: true } | { ok: false; error: keyof typeof LINK_ERRORS }> {
  const c = (code ?? "").trim().toLowerCase();
  if (!SHORT_CODE_RE.test(c)) return { ok: false, error: "code" };
  if (!isOwnSite(url)) return { ok: false, error: "path" };
  const list = await listShortLinks();
  if (list.some((l) => l.code === c)) return { ok: false, error: "taken" };
  if (list.length >= SHORT_LINKS_MAX) return { ok: false, error: "full" };
  await saveList([...list, { code: c, url, createdAt: new Date().toISOString(), by: by.name }], by.userId);
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "campaign.short_link", entityType: "short_link", entityId: c, after: { url } });
  return { ok: true };
}

/** Turn a short link off or on again (kept in the list; nothing is deleted). */
export async function setShortLinkOff(code: string, off: boolean, by: { userId: number | null; name: string }): Promise<boolean> {
  const list = await listShortLinks();
  const i = list.findIndex((l) => l.code === code);
  if (i < 0) return false;
  list[i] = { ...list[i], off };
  await saveList(list, by.userId);
  await db.insert(schema.auditLog).values({ userId: by.userId, action: off ? "campaign.short_link_off" : "campaign.short_link_on", entityType: "short_link", entityId: code });
  return true;
}

/** Where a /go/<code> link goes, or null (switch Off, unknown or turned-off code, or not our own website). */
export async function resolveShortLink(code: string): Promise<string | null> {
  if (!(await campaignLinksOn())) return null;
  const c = (code ?? "").trim().toLowerCase();
  if (!SHORT_CODE_RE.test(c)) return null;
  const hit = (await listShortLinks()).find((l) => l.code === c && !l.off);
  return hit && isOwnSite(hit.url) ? hit.url : null;
}
