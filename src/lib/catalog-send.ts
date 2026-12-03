import { codeSwitch } from "@/lib/code-switches";
import { and, asc, eq, gte, inArray, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BUSINESS_NAME, PUBLIC_PHONE_DISPLAY, config } from "@/lib/config";
import { sendEmail, sendSms } from "@/lib/notify";
import { toE164 } from "@/lib/phone";
import { logStamp } from "@/lib/phone-promo";

/**
 * Key 8 catalog (Abraham, Phone Menu v3): by text (once Twilio approves texting) or by email, built from the Admin
 * catalog. Requesting the catalog never signs anyone up for promo texts. Every request is logged on the contact;
 * a failed send alerts Abraham.
 */

/**
 * The info@ "subject Catalog" auto-reply (section 9). Abraham approved the wording on Nov 13, 2026 (the key 8 catalog
 * email with his PDF). It runs once the Cloudflare Email Worker is connected (INBOUND_EMAIL_SECRET set in Vercel).
 */
export const infoCatalogAutoreplyOn = (env: Record<string, string | undefined> = process.env) => Boolean(env.INBOUND_EMAIL_SECRET || env.AUTH_SECRET);

export async function catalogLines() {
  const cats = await db.select().from(schema.categories).where(eq(schema.categories.active, true)).orderBy(asc(schema.categories.ivrDigit), asc(schema.categories.id));
  const out: { category: string; items: { name: string; description: string }[] }[] = [];
  for (const c of cats) {
    const items = await db
      .select({ name: schema.products.name, description: schema.products.description })
      .from(schema.products)
      .where(and(eq(schema.products.categoryId, c.id), eq(schema.products.active, true)))
      .orderBy(asc(schema.products.id));
    if (items.length) out.push({ category: c.name, items });
  }
  return out;
}

/** The catalog email: subject "Hup Up Attractions catalog", categories and items from Admin, the Rentals link. */
export async function catalogEmail() {
  const lines = await catalogLines();
  const { loadPromptOverrides, promptText } = await import("@/lib/ivr/prompts");
  const p = await loadPromptOverrides(); // wording from Hotline prompts > Texts and emails
  const text = [
    promptText(p, "msg_catalog_email_top"),
    ...lines.flatMap((c) => ["", c.category, ...c.items.map((i) => `- ${i.name}${i.description ? `: ${i.description}` : ""}`)]),
    "",
    promptText(p, "msg_catalog_email_bottom"),
  ].join("\n");
  return { subject: promptText(p, "msg_catalog_email_subject"), text };
}

export async function sendCatalogEmail(to: string) {
  const { subject, text } = await catalogEmail();
  const { getSettings } = await import("@/lib/settings");
  const s = await getSettings();
  // The PDF goes along only while "attach automatically" is on; the catalog's name is added to the subject
  const { catalogPdfAttachment } = await import("@/lib/catalog-pdf");
  const pdf = s.catalogAutoAttach !== false ? await catalogPdfAttachment().catch(() => null) : null;
  // With the PDF attached: the catalog email wording (approved by Abraham, Nov 17, 2026; the Owner can edit it in Admin)
  if (pdf) {
    const t = catalogEmailTemplate(s);
    // "View the catalog" inside the box, opening the PDF on hupupattractions.com; the PDF stays attached (Nov 23, 2026)
    const { catalogButton } = await import("@/lib/catalog-pdf");
    const button = await catalogButton();
    return sendEmail(to, t.subject, t.body, [pdf], { noThanks: true, kind: "catalog", button });
  }
  return sendEmail(to, subject, text, [], { kind: "catalog" });
}

export const CATALOG_NAME_TAG = "{Catalog Name}";
export const CATALOG_EMAIL_SUBJECT_DEFAULT = `${CATALOG_NAME_TAG} - Hup Up Attractions`;
export const CATALOG_EMAIL_BODY_DEFAULT = `Dear valued customer,\n\nFind our ${CATALOG_NAME_TAG} attached. You can call us anytime to book with our automated system at (845) 777-7585 Ext. 1.\n\nThank you for choosing Hup Up Attractions!`;
const fillName = (t: string, name: string) => t.split(CATALOG_NAME_TAG).join(name);

/** "{Catalog Name} - Hup Up Attractions" */
export const catalogEmailSubject = (name: string) => fillName(CATALOG_EMAIL_SUBJECT_DEFAULT, name);
/** The approved catalog email (the logo header and signature are added to every email). */
export const catalogEmailBody = (name: string) => fillName(CATALOG_EMAIL_BODY_DEFAULT, name);

/**
 * The catalog email as it goes out (the automatic one and Compose > Add our catalog): the Owner's edited wording from
 * Admin, Catalog email & text, or the approved wording when blank, with the catalog's name filled in.
 */
export function catalogEmailTemplate(s: Record<string, unknown>): { subject: string; body: string } {
  const name = String(s.catalogName ?? "").trim() || "catalog";
  const subject = String(s.catalogEmailSubjectText ?? "").trim() || CATALOG_EMAIL_SUBJECT_DEFAULT;
  const body = String(s.catalogEmailBodyText ?? "").replace(/\r\n/g, "\n").trim() || CATALOG_EMAIL_BODY_DEFAULT;
  return { subject: fillName(subject, name), body: fillName(body, name) };
}

/** The catalog text (Abraham, word for word). */
export const catalogText = () => `${BUSINESS_NAME}: Here is our catalog: hupupattractions.com/#rentals To book, call ${PUBLIC_PHONE_DISPLAY}.`;

/** Log a catalog request on the contact (by the caller's phone, or the email address), and alert Abraham on failure. */
export async function recordCatalogRequest(input: { callerPhone: string | null; channel: "text" | "email"; to: string; sent: boolean; source: "phone" | "email" | "text_keyword"; reason?: string; quiet?: boolean }) {
  const phone = input.callerPhone ?? (input.channel === "text" ? toE164(input.to) : null);
  let customerId: number | null = null;
  if (phone) {
    const [c] = await db.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.phone, phone)).limit(1);
    customerId = c?.id ?? (await db.insert(schema.customers).values({ phone, name: null }).returning({ id: schema.customers.id }))[0].id;
  } else if (input.channel === "email") {
    const [c] = await db.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.email, input.to)).limit(1);
    customerId = c?.id ?? null;
  }
  await db.insert(schema.auditLog).values({
    action: input.sent ? "catalog.sent" : "catalog.failed",
    entityType: "customer",
    entityId: customerId ? String(customerId) : input.to,
    after: { channel: input.channel, to: input.to, source: input.source, at: logStamp() },
  });
  if (!input.sent && !input.quiet) {
    const msg = `${BUSINESS_NAME}: a catalog ${input.channel} to ${input.to} failed to send (${friendlyStamp()}).${input.reason ? ` ${input.reason}` : ""}`;
    const owner = process.env.ADMIN_EMAIL;
    if (owner) await sendEmail(owner, "Catalog failed to send", msg).catch(() => null);
    const ownerPhone = toE164(config.adminPhone());
    if (ownerPhone && process.env.TWILIO_MESSAGING_SERVICE_SID) await sendSms(ownerPhone, msg, { kind: "system", event: "owner_alert" }).catch(() => null);
  }
  return customerId;
}

/** "Tuesday, November 17, 2026 at 10:58 PM" in New York time, once (Abraham, Nov 18, 2026). */
export function friendlyStamp(now = new Date()): string {
  const d = now.toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const t = now.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
  return `${d} at ${t}`;
}

/** Subject "Catalog" or "catalogue", any capitals (Abraham, section 9). Allows "Re:"/"Fwd:" and spaces around it. */
export function isCatalogSubject(subject: string | null | undefined): boolean {
  return /^\s*((re|fwd?)\s*:\s*)*catalog(ue)?\s*[.!]?\s*$/i.test(subject ?? "");
}

/**
 * An email to info@ (via the Cloudflare Email Worker, once Abraham OKs the DNS change). Logs every catalog request;
 * replies with the PDF at most once per sender per day (New York day), and only once infoCatalogAutoreplyOn().
 */
export async function handleCatalogEmail(senderRaw: string, subject: string | null, now = new Date(), send: (to: string) => Promise<{ sent: boolean }> = sendCatalogEmail) {
  const sender = senderRaw.trim().toLowerCase();
  if (!isCatalogSubject(subject)) return { replied: false, reason: "not_catalog" as const };
  if (!/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(sender)) return { replied: false, reason: "bad_sender" as const };
  const nyDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  // Extra check E11 (Nov 27, 2026): the check and the request row happen under a lock on this sender, and the row is
  // saved as "sending" before the email goes out, so two Catalog emails from one address at once send only one reply.
  const claim = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"catalog-email:" + sender}))`);
    const earlier = await tx
      .select()
      .from(schema.catalogEmailRequests)
      .where(and(eq(schema.catalogEmailRequests.sender, sender), gte(schema.catalogEmailRequests.createdAt, new Date(now.getTime() - 36 * 3600_000))));
    // Abraham, Nov 30, 2026, 12:47 PM ("the automatic reply by email is not working"): a reply that was cut off midway
    // (left as "sending") blocked that sender for the rest of the day; it now counts only for 10 minutes
    const stillSending = (r: { reason: string | null; createdAt: Date }) => r.reason === "sending" && now.getTime() - r.createdAt.getTime() < 10 * 60_000;
    const today = earlier.some((r) => (r.replied || stillSending(r)) && nyDay(r.createdAt) === nyDay(now));
    const reason = !infoCatalogAutoreplyOn() ? "autoreply_off" : today ? "already_today" : null;
    const [row] = await tx
      .insert(schema.catalogEmailRequests)
      .values({ sender, subject: subject?.slice(0, 200) ?? null, replied: false, reason: reason ?? "sending", createdAt: now })
      .returning({ id: schema.catalogEmailRequests.id });
    return { id: row.id, reason };
  });
  if (claim.reason) {
    console.log(`[catalog email] request not answered: ${claim.reason}`); // no address in the logs
    return { replied: false, reason: claim.reason };
  }
  const r = await send(sender).catch((e: Error) => ({ sent: false, error: e.message }));
  const replied = r.sent;
  await db.update(schema.catalogEmailRequests).set({ replied, reason: replied ? null : "send_failed" }).where(eq(schema.catalogEmailRequests.id, claim.id));
  console.log(`[catalog email] request ${replied ? "answered" : "NOT answered: the send failed"}`);
  // Logged on the contact like the phone and text catalog requests; a failed send alerts the Owner by email and text
  await recordCatalogRequest({ callerPhone: null, channel: "email", to: sender, sent: replied, source: "email", reason: replied ? undefined : (r as { error?: string }).error }).catch((e) => console.error("catalog request log failed", e));
  return { replied, reason: replied ? null : ("send_failed" as const) };
}

/** Section 18: texting CATALOG to the hotline gets the catalog text back. Not active yet: waits for Twilio texting. */
export const SMS_CATALOG_REPLY_ON = true; // Abraham, Nov 16, 2026: on (same text as key 8; once per number per day; never after STOP)

/** The whole text is "catalog" or "catalogue", any capitals, spaces and punctuation ignored. */
export function isCatalogText(body: string | null | undefined): boolean {
  return /^catalog(ue)?$/i.test((body ?? "").replace(/[^a-z]/gi, ""));
}

/**
 * Reply to a CATALOG text: once per number per New York day; never to a number that replied STOP; never a promo
 * sign-up. Logged on the contact. `send` is the app's normal text sender (STOP/HELP rules apply there too).
 */
export async function replyToCatalogText(
  from: string,
  opts: { optedOut: boolean; on?: boolean; now?: Date; send: (to: string, body: string, mediaUrls?: string[]) => Promise<{ sent: boolean }> },
) {
  const on = opts.on ?? codeSwitch("sms_catalog_reply", SMS_CATALOG_REPLY_ON); // O-20: Admin switch
  const now = opts.now ?? new Date();
  if (!on) return { replied: false, reason: "not_active" as const };
  if (opts.optedOut) return { replied: false, reason: "opted_out" as const };
  // Extra check E7 (Nov 27, 2026): the once-a-day check and a "sending" mark happen under a lock on this number, so two
  // requests at once (a double click, the website and the phone together) send the catalog only once.
  const claimId = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"catalog-text:" + from}))`);
    if (await catalogTextedToday(from, now, tx as unknown as typeof db)) return null;
    const [row] = await tx.insert(schema.auditLog).values({ action: CATALOG_TEXT_CLAIM, entityType: "phone", entityId: from }).returning({ id: schema.auditLog.id });
    return row.id;
  });
  if (claimId === null) return { replied: false, reason: "already_today" as const };
  const { messageText } = await import("@/lib/ivr/prompts");
  const r = await sendCatalogMessages(await messageText("msg_catalog_text"), (body, media) => opts.send(from, body, media), { to: from, channel: "text" }).catch((): { sent: boolean; reason?: string; quiet?: boolean } => ({ sent: false, reason: "send_failed" }));
  // not sent: the mark is released, so a later try today can still send it
  if (!r.sent) await db.update(schema.auditLog).set({ action: "catalog.text_claim_released" }).where(eq(schema.auditLog.id, claimId));
  await recordCatalogRequest({ callerPhone: from, channel: "text", to: from, sent: r.sent, source: "text_keyword", reason: r.reason, quiet: r.quiet });
  return { replied: r.sent, reason: r.sent ? null : ("send_failed" as const) };
}

const CATALOG_TEXT_CLAIM = "catalog.text_claimed";

/** True when this number already got (or is getting) the catalog texts today, New York day. */
export async function catalogTextedToday(phone: string, now = new Date(), exec: typeof db = db): Promise<boolean> {
  const nyDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const since = new Date(now.getTime() - 36 * 3600_000);
  const sent = await exec
    .select({ at: schema.messages.createdAt })
    .from(schema.messages)
    // Deep check Nov 29 03:00 T13: a catalog text that failed, was blocked or canceled never counts as sent (the customer
    // could otherwise not get it again that day and was told it was sent); a held one still goes out, so it counts
    .where(and(eq(schema.messages.toNumber, phone), eq(schema.messages.event, "catalog_reply"), gte(schema.messages.createdAt, since), notInArray(schema.messages.status, ["failed", "blocked", "undelivered", "canceled"])));
  const claimed = await exec
    .select({ at: schema.auditLog.createdAt })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, CATALOG_TEXT_CLAIM), eq(schema.auditLog.entityId, phone), gte(schema.auditLog.createdAt, since)));
  // T13: a claim whose texts all failed afterwards (the carrier) no longer counts; one still sending does
  const failed = await exec
    .select({ at: schema.messages.createdAt })
    .from(schema.messages)
    .where(and(eq(schema.messages.toNumber, phone), eq(schema.messages.event, "catalog_reply"), gte(schema.messages.createdAt, since), inArray(schema.messages.status, ["failed", "blocked", "undelivered", "canceled"])));
  const live = claimed.filter((c) => !failed.some((f) => f.at.getTime() >= c.at.getTime()) || sent.some((m) => m.at.getTime() >= c.at.getTime()));
  return [...sent, ...live].some((r) => nyDay(r.at) === nyDay(now));
}

/**
 * The catalog by text as separate messages (Abraham, Nov 17, 2026): first picture 1 with the catalog words, then
 * picture 2 alone (no words), in that order. Without pictures it is the words only, as before.
 */
/** The catalog photos for texts, in order, each with its own text (Abraham, Nov 17, 2026, item 14). */
export type CatalogTextItem = { photo: string; text: string };
export function parseCatalogTextItems(raw: unknown): CatalogTextItem[] {
  try {
    const list = JSON.parse(String(raw || "[]"));
    if (!Array.isArray(list)) return [];
    return list
      .map((x) => ({ photo: String(x?.photo ?? ""), text: String(x?.text ?? "").slice(0, 1500) }))
      .filter((x) => /^\/api\/catalog-photo\/catalog\/text\/[a-z0-9-]+\.(jpg|png|webp)$/.test(x.photo))
      .slice(0, 10);
  } catch {
    return [];
  }
}

export async function catalogTextMessages(words: string, channel?: import("@/lib/setting-scope").Channel): Promise<{ body: string; mediaUrls: string[] }[]> {
  const { getSettings } = await import("@/lib/settings");
  const { config } = await import("@/lib/config");
  const s = await getSettings();
  const abs = (p: string) => (p ? new URL(p, config.baseUrl()).toString() : "");
  // Abraham, Nov 18, 2026 (approved): the first text alone, "Hup Up Attractions: Here is our {Catalog Name}! ...",
  // then every catalog photo as its own message, in order. No photos: nothing is sent (the Owner sees it in Admin).
  const all = await catalogPhotos(s);
  if (!all.length) return [];
  // Deep check addendum: the most pictures (blank = all, as today) and each choice's scope (dates, channels, Shabbos)
  const { scopedValue } = await import("@/lib/setting-scope");
  const max = Number(String((await scopedValue("catalogTextMaxPictures", { channel })) ?? "").trim());
  const photos = Number.isInteger(max) && max >= 1 ? all.slice(0, max) : all;
  const first = { body: words.split(CATALOG_NAME_TAG).join(await catalogDisplayName(s)), mediaUrls: [] as string[] };
  // OT-03 (deep check, Dec 3, 2026): catalogTextMode. "series" (default) = today; "one_message" = the first text with
  // up to 10 pictures in the same message (no picture texts); "first_two" = the first text, then only 2 pictures.
  // Addendum: "first_text_only" = the first text alone, no pictures; "pictures_only" = the pictures with their words,
  // without the first text.
  const mode = String((await scopedValue("catalogTextMode", { channel })) ?? "series");
  if (mode === "first_text_only") return [first];
  // Decided item O13 alternative: one text with the link to the catalog PDF, no pictures (no PDF yet: as today)
  if (mode === "link") {
    const { currentCatalog, catalogPdfUrl } = await import("@/lib/catalog-pdf");
    const pdf = await currentCatalog().catch(() => null);
    if (pdf) return [{ body: `${first.body}\n${catalogPdfUrl(config.baseUrl(), pdf.id)}`, mediaUrls: [] }];
  }
  if (mode === "pictures_only") return photos.map((p) => ({ body: p.text, mediaUrls: [abs(p.photo)] }));
  if (mode === "one_message") {
    // Twilio takes at most 10 files and 5 MB in one picture text: the pictures that fit go with the first text, the
    // rest follow one by one as today (a size that cannot be read counts as the 4 MB photo limit)
    const { MMS_MAX_FILES, MMS_MAX_TOTAL_BYTES } = await import("@/lib/message-files");
    const { PHOTO_MAX_BYTES, r2Size } = await import("@/lib/r2");
    const sizes = await Promise.all(photos.map((p) => r2Size(p.photo.replace("/api/catalog-photo/", ""))));
    let total = 0;
    let n = 0;
    while (n < photos.length && n < MMS_MAX_FILES && total + (sizes[n] ?? PHOTO_MAX_BYTES) <= MMS_MAX_TOTAL_BYTES) total += sizes[n++] ?? PHOTO_MAX_BYTES;
    n = Math.max(n, 1);
    return [{ body: first.body, mediaUrls: photos.slice(0, n).map((p) => abs(p.photo)) }, ...photos.slice(n).map((p) => ({ body: p.text, mediaUrls: [abs(p.photo)] }))];
  }
  const list = mode === "first_two" ? photos.slice(0, 2) : photos;
  return [first, ...list.map((p) => ({ body: p.text, mediaUrls: [abs(p.photo)] }))];
}

/** The catalog's name from Admin; else the catalog PDF's file name (without .pdf); else "catalog". */
export async function catalogDisplayName(s: Record<string, unknown>): Promise<string> {
  const name = String(s.catalogName ?? "").trim();
  if (name) return name;
  const { currentCatalog } = await import("@/lib/catalog-pdf");
  const pdf = await currentCatalog().catch(() => null);
  const fromFile = pdf?.fileName.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim();
  return fromFile || "catalog";
}

/**
 * The catalog photos, in order: the "Catalog by text" photos (each with its own text); else the two older catalog
 * pictures; else the photo of every item in Catalog (active, not in Garbage), in the catalog's order, no text.
 */
export async function catalogPhotos(s: Record<string, unknown>): Promise<{ photo: string; text: string }[]> {
  const items = parseCatalogTextItems(s.catalogTextItems);
  if (items.length) return items;
  const two = [String(s.catalogTextPicture1 ?? ""), String(s.catalogTextPicture2 ?? "")].filter(Boolean);
  if (two.length) return two.map((photo) => ({ photo, text: "" }));
  const { isNull } = await import("drizzle-orm");
  const rows = await db
    .select({ photo: schema.products.imageUrl, active: schema.products.active, trashedAt: schema.products.trashedAt, catActive: schema.categories.active })
    .from(schema.products)
    .innerJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
    .where(and(eq(schema.products.active, true), eq(schema.categories.active, true), isNull(schema.products.trashedAt)))
    .orderBy(asc(schema.categories.sortOrder), asc(schema.categories.id), asc(schema.products.sortOrder), asc(schema.products.id));
  // Hotline A item 5 (Dec 1, 2026): at most MAX_CATALOG_PICTURES item photos (it was 30, so one request sent 31 picture
  // texts), the same cap as the Owner's own catalog picture list
  return rows.filter((r) => r.photo && r.photo.startsWith("/api/catalog-photo/")).slice(0, MAX_CATALOG_PICTURES).map((r) => ({ photo: r.photo!, text: "" }));
}

/** The most catalog pictures one request sends (Hotline A item 5; the Owner's own list allows 10 too). */
export const MAX_CATALOG_PICTURES = 10;

/**
 * Send the catalog messages one after the other; the first decides whether it counts as sent. Hotline A item 5:
 * with `later` (the phone), the pictures after the first text are sent after the call step has answered, so the
 * caller never waits while they go out.
 */
export async function sendCatalogMessages(words: string, send: (body: string, mediaUrls: string[]) => Promise<{ sent: boolean }>, opts: { later?: (fn: () => Promise<unknown>) => void; to?: string; channel?: import("@/lib/setting-scope").Channel } = {}): Promise<{ sent: boolean; reason?: string; quiet?: boolean }> {
  const msgs = await catalogTextMessages(words, opts.channel);
  if (!msgs.length) {
    // No catalog photos in Admin (Abraham, Nov 18, 2026): nothing is sent; the Owner sees it in Admin
    const { getSettings, saveSetting } = await import("@/lib/settings");
    // Extra check E6 (Nov 27, 2026): the Owner is told at most once an hour, not on every request
    const before = Date.parse(String((await getSettings()).catalogTextMissingAt ?? ""));
    const quiet = Number.isFinite(before) && Date.now() - before < 3600_000;
    await saveSetting("catalogTextMissingAt", new Date().toISOString());
    return { sent: false, reason: "No catalog photos are uploaded in Admin, so the catalog was not sent.", quiet };
  }
  // OT-12: the JOIN invite with the catalog (catalogJoinInvite; "none" by default = today)
  const { catalogInvite, markCatalogInvite } = await import("@/lib/catalog-join-invite");
  const invite = await catalogInvite(opts.to, opts.channel).catch(() => null);
  const first = await send(invite?.mode === "appended" ? `${msgs[0].body}\n\n${invite.words}` : msgs[0].body, msgs[0].mediaUrls);
  if (first.sent && invite?.mode === "appended") await markCatalogInvite(invite.phone, invite.mode);
  const rest = async () => {
    for (const m of msgs.slice(1)) await send(m.body, m.mediaUrls);
    if (invite?.mode === "separate" && (await send(invite.words, [])).sent) await markCatalogInvite(invite.phone, invite.mode);
  };
  if (first.sent) {
    if (opts.later) opts.later(rest);
    else await rest();
  }
  return first;
}
