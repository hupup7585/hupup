import { and, asc, desc, eq, gte, inArray, like, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/*
 * Text auto-replies (Abraham, Nov 30, 2026, final):
 *  12:33 AM: repeat requests by text are ignored. A keyword auto-reply that this number already got in the last 30 days
 *    is not sent again (the message is kept in the customer's texts as "ignored - repeat within 30 days"); the catalog by
 *    text: 7 days. STOP, HELP, START (and UNSTOP, JOIN) are always answered as now, never ignored. Both windows are
 *    Admin settings.
 *  12:34 AM: the Owner's "Text auto-replies" page: add as many keyword replies as he wants, edit, On | Off, delete only
 *    by his own click; attach a file (MMS, or a link when MMS cannot carry it); each reply's own "Do not send again to
 *    the same number for:" (the 30-day rule to start; the catalog 7 days). Every change logged (who, when, Eastern).
 *  12:38 AM: "Only answer if the customer already texted:" [a previous keyword] "within:" [a time]: keywords in a row,
 *    any length. Without the previous word inside the window the reply is not sent and the text is treated as unknown.
 */
export type AutoReply = typeof schema.smsAutoReplies.$inferSelect;
export type Unit = "minutes" | "hours" | "days";
export const UNITS: Unit[] = ["minutes", "hours", "days"];
const UNIT_MS: Record<Unit, number> = { minutes: 60_000, hours: 3600_000, days: 86400_000 };

/** The carrier words: always answered as now, never an auto-reply, never a repeat window (12:34 AM, point 4). */
export const FIXED_KEYWORDS = ["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "REVOKE", "OPTOUT", "HELP", "INFO", "START", "UNSTOP", "JOIN", "YES", "NOPROMO"];

/** A text as a keyword: capitals, letters and digits only ("Catalog!" -> "CATALOG", "price list" -> "PRICELIST"). */
export const normWord = (t: string) => t.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const keywordsOf = (r: Pick<AutoReply, "keywords">) => r.keywords.split(",").map(normWord).filter(Boolean);

/** The Admin defaults (12:33 AM, point 4): 30 days for every reply, 7 days for the catalog. */
export async function repeatDefaults(): Promise<{ days: number; catalogDays: number }> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as Record<string, unknown>;
  const n = (v: unknown, d: number) => {
    const x = Math.floor(Number(v));
    return Number.isFinite(x) && x >= 0 && x <= 3650 ? x : d;
  };
  return { days: n(s.smsRepeatDays, 30), catalogDays: n(s.smsCatalogRepeatDays, 7) };
}

/** This reply's "Do not send again" window in milliseconds (its own, else the Admin default). */
export async function repeatWindowMs(r: AutoReply): Promise<number> {
  if (r.repeatAmount !== null && r.repeatAmount !== undefined) return Math.max(0, r.repeatAmount) * UNIT_MS[r.repeatUnit as Unit];
  const d = await repeatDefaults();
  return (r.isCatalog ? d.catalogDays : d.days) * UNIT_MS.days;
}

export const windowWords = (ms: number) => {
  for (const [u, m] of [["days", UNIT_MS.days], ["hours", UNIT_MS.hours], ["minutes", UNIT_MS.minutes]] as const) if (ms >= m && ms % m === 0) return `${ms / m} ${ms / m === 1 ? u.slice(0, -1) : u}`;
  return `${Math.round(ms / 60_000)} minutes`;
};

export async function listAutoReplies(channel?: "sms" | "email"): Promise<AutoReply[]> {
  const all = await db.select().from(schema.smsAutoReplies).orderBy(asc(schema.smsAutoReplies.id));
  return channel ? all.filter((r) => (r.channel ?? "sms") === channel) : all;
}

/*
 * Automatic Replies (Abraham, Nov 30, 2026, 12:47 PM ET): new or changed reply words are customer wording, so they are
 * saved Off and "Waiting for Owner approval"; switching a reply On is the Owner's approval of those exact words. A reply
 * goes out only while it is On AND its words are the approved ones (an edit after approval waits again).
 */
export const approved = (r: Pick<AutoReply, "reply" | "approvedText" | "emailSubject" | "channel">) => r.approvedText !== null && r.approvedText === approvalKey(r);
/** What is approved: the reply words, and for an email its subject too. */
export const approvalKey = (r: Pick<AutoReply, "reply" | "emailSubject" | "channel">) => ((r.channel ?? "sms") === "email" && r.emailSubject ? `${r.emailSubject}\n${r.reply}` : r.reply);
export const isLive = (r: AutoReply) => r.enabled && approved(r);

export const ACTIVE_HOURS = { always: "Always", closed: "Only while we are closed (after hours, Shabbos and Yom Tov)", shabbos: "Only on Shabbos and Yom Tov" } as const;
export type ActiveHours = keyof typeof ACTIVE_HOURS;

/** Is this reply's active time now? (Business hours and Shabbos / Yom Tov from the Admin settings.) */
export async function activeNow(r: Pick<AutoReply, "activeHours">, now = new Date()): Promise<boolean> {
  const a = (r.activeHours ?? "always") as ActiveHours;
  if (a === "always") return true;
  const { getSettings } = await import("@/lib/settings");
  const s = await getSettings();
  const { bookingLock } = await import("@/lib/jewish-calendar");
  const shabbos = bookingLock(now, s as never).locked;
  if (a === "shabbos") return shabbos;
  const { officeOpenNow } = await import("@/lib/business-hours");
  return shabbos || !officeOpenNow(now, s as never);
}

/** The reply for this text (a live text reply with this exact keyword), or null. */
export async function replyFor(text: string): Promise<AutoReply | null> {
  const w = normWord(text);
  if (!w || FIXED_KEYWORDS.includes(w)) return null;
  const all = (await listAutoReplies("sms")).filter(isLive);
  return all.find((r) => keywordsOf(r).includes(w)) ?? null;
}

const eventOf = (id: number) => `auto_reply:${id}`;

/**
 * Handle one incoming text that is not a carrier word. Returns "sent", "ignored" (a repeat inside the window, logged),
 * "unknown" (a chain step without its previous word, logged; the text is handled as any other message) or null (no
 * reply for it).
 */
export async function handleAutoReply(input: { from: string; text: string; customerId: number | null; inboundId?: number | null; now?: Date }): Promise<"sent" | "ignored" | "unknown" | null> {
  const now = input.now ?? new Date();
  const r = await replyFor(input.text);
  if (!r) return null;
  if (!(await activeNow(r, now))) return null; // outside its active time: handled as any other message
  // 12:38 AM: a step that needs the previous word, texted inside its window
  if (r.afterReplyId) {
    const [prev] = await db.select().from(schema.smsAutoReplies).where(eq(schema.smsAutoReplies.id, r.afterReplyId)).limit(1);
    const words = prev ? keywordsOf(prev) : [];
    const since = new Date(now.getTime() - Math.max(0, r.afterAmount) * UNIT_MS[r.afterUnit as Unit]);
    const earlier = await db
      .select({ id: schema.messages.id, body: schema.messages.body })
      .from(schema.messages)
      .where(and(eq(schema.messages.contactPhone, input.from), eq(schema.messages.direction, "in"), gte(schema.messages.createdAt, since)))
      .orderBy(desc(schema.messages.id))
      .limit(50);
    const had = earlier.some((m) => m.id !== input.inboundId && words.includes(normWord(m.body)));
    if (!had) {
      await logLine(input, r, `not answered - ${prev ? `needs "${keywordsOf(prev)[0] ?? ""}" first` : "its previous keyword was deleted"}`, "auto_reply_unknown");
      return "unknown";
    }
  }
  // 12:33 AM: a repeat inside the window is ignored and logged
  const win = await repeatWindowMs(r);
  // Deep check Nov 30 03:00 Z19: the same keyword twice at the same moment (two webhooks at once) passed the check below
  // twice and both were answered (a catalog auto-reply sent the whole catalog twice): one claim per number and reply
  // (a short marker row, taken over after a minute if a run stopped), held until the reply is written down
  const lockKey = `lock:auto-reply:${input.from}:${r.id}`;
  if (win > 0) {
    const got = await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${lockKey}, '"locked"'::jsonb, now())
      ON CONFLICT (key) DO UPDATE SET updated_at = now() WHERE app_settings.updated_at < now() - interval '60 seconds' RETURNING key`);
    if (!got.rows.length) {
      await logLine(input, r, `ignored - repeat within ${windowWords(win)}`, "auto_reply_ignored");
      return "ignored";
    }
  }
  try {
    return await answer(input, r, win, now);
  } finally {
    if (win > 0) await db.execute(sql`DELETE FROM app_settings WHERE key = ${lockKey}`).catch(() => undefined);
  }
}

async function answer(input: { from: string; text: string; customerId: number | null; inboundId?: number | null }, r: AutoReply, win: number, now: Date): Promise<"sent" | "ignored" | null> {
  if (win > 0) {
    const [last] = await db
      .select({ id: schema.messages.id })
      .from(schema.messages)
      .where(and(eq(schema.messages.toNumber, input.from), eq(schema.messages.direction, "out"), eq(schema.messages.event, eventOf(r.id)), gte(schema.messages.createdAt, new Date(now.getTime() - win)), sql`${schema.messages.status} not in ('blocked', 'failed', 'undelivered', 'canceled')`))
      .limit(1);
    if (last) {
      await logLine(input, r, `ignored - repeat within ${windowWords(win)}`, "auto_reply_ignored");
      return "ignored";
    }
  }
  const { sendMessage } = await import("@/lib/sms");
  if (r.isCatalog) {
    const { sendCatalogMessages } = await import("@/lib/catalog-send");
    const { messageText } = await import("@/lib/ivr/prompts");
    const words = r.reply.trim() || (await messageText("msg_catalog_text"));
    const s = await sendCatalogMessages(words, (body, media) => sendMessage({ to: input.from, body, ...(media.length ? { mediaUrls: media } : {}), kind: "system", event: eventOf(r.id), customerId: input.customerId }), { to: input.from, channel: "text" });
    return s.sent ? "sent" : null;
  }
  let body = r.reply.trim();
  const mediaUrls: string[] = [];
  if (r.fileId) {
    const [f] = await db.select().from(schema.messageFiles).where(eq(schema.messageFiles.id, r.fileId)).limit(1);
    if (f) {
      const { messageFileLink } = await import("@/lib/signed-link");
      const { MMS_MAX_TOTAL_BYTES } = await import("@/lib/message-files");
      const mms = /^(image\/(jpeg|png|gif)|application\/pdf)$/.test(f.contentType) && f.sizeBytes <= MMS_MAX_TOTAL_BYTES;
      if (mms) mediaUrls.push(messageFileLink(f.id));
      // a file MMS cannot carry: its link. Deep check Nov 30 03:00 Z12: 30 days (the 24-hour MMS link answered
      // "Forbidden" when the customer opened the text the next day)
      else body = `${body}${body ? " " : ""}${messageFileLink(f.id, Date.now(), 30 * 86_400)}`;
    }
  }
  if (!body && !mediaUrls.length) return null;
  const s = await sendMessage({ to: input.from, body, ...(mediaUrls.length ? { mediaUrls } : {}), kind: "system", event: eventOf(r.id), customerId: input.customerId });
  return s.sent ? "sent" : null;
}

/** A line in the customer's texts (not sent): why the auto-reply did not go out. */
async function logLine(input: { from: string; customerId: number | null }, r: AutoReply, note: string, event: string) {
  await db.insert(schema.messages).values({ direction: "out", fromNumber: process.env.TWILIO_PHONE_NUMBER ?? null, toNumber: input.from, contactPhone: input.from, body: `${keywordsOf(r)[0] ?? "Auto-reply"}: ${note}`, mediaUrls: [], kind: "system", event, status: "ignored", customerId: input.customerId });
}

const eastern = (d = new Date()) => `${d.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })} ET`;

export type AutoReplyInput = { keywords: string; reply: string; enabled: boolean; isCatalog: boolean; repeatAmount: number | null; repeatUnit: Unit; afterReplyId: number | null; afterAmount: number; afterUnit: Unit; fileId?: number | null; channel?: "sms" | "email"; emailMatch?: "subject" | "any"; emailSubject?: string; activeHours?: ActiveHours };

/** Check an Owner edit; a message for him, or null when it is fine. */
export async function checkAutoReply(input: AutoReplyInput, id: number | null): Promise<string | null> {
  const channel = input.channel ?? "sms";
  const words = input.keywords.split(",").map(normWord).filter(Boolean);
  const anyEmail = channel === "email" && input.emailMatch === "any";
  if (!words.length && !anyEmail) return channel === "email" ? "Type the word the subject must contain (for example PRICES), or choose Any email." : "Type the keyword the customer texts (for example PRICES).";
  // STOP, START, HELP and the other carrier words stay the legal replies: never a custom trigger, on texts or emails
  const fixed = words.filter((w) => FIXED_KEYWORDS.includes(w));
  if (fixed.length) return `${fixed.join(", ")} is a carrier word: it is always answered the usual way and cannot be an auto-reply.`;
  // audit (Dec 2, 2026): the Owner's extra STOP, HELP and NOPROMO words (Text rules) are answered as those keywords,
  // so a text auto-reply on one of them would never go out
  if (channel === "sms") {
    const { extraKeywords } = await import("@/lib/text-rules");
    const x = await extraKeywords();
    const taken = words.filter((w) => [...x.stop, ...x.help, ...x.nopromo].includes(w));
    if (taken.length) return `${taken.join(", ")} is already an extra STOP, HELP or NOPROMO word (Messages and triggers > Text rules), so it cannot be an auto-reply.`;
  }
  if (!input.isCatalog && !input.reply.trim() && !input.fileId) return "Type the reply (or attach a file).";
  if (channel === "email" && (input.emailSubject ?? "").length > 200) return "Please keep the email subject under 200 characters.";
  if (input.activeHours && !(input.activeHours in ACTIVE_HOURS)) return "Choose when the reply is active.";
  if (input.reply.length > 1500) return "Please keep the reply under 1,500 characters.";
  if (!UNITS.includes(input.repeatUnit) || !UNITS.includes(input.afterUnit)) return "Choose minutes, hours or days.";
  if (input.repeatAmount !== null && (!Number.isInteger(input.repeatAmount) || input.repeatAmount < 0 || input.repeatAmount > 100000)) return "Type a whole number for \"Do not send again\".";
  if (!Number.isInteger(input.afterAmount) || input.afterAmount < 1 || input.afterAmount > 100000) return "Type a whole number (1 or more) for \"within\".";
  const others = (await listAutoReplies(channel)).filter((r) => r.id !== id);
  if (anyEmail && others.some((r) => r.emailMatch === "any")) return "Another email reply already answers any email. Turn that one into a subject reply first.";
  const taken = words.filter((w) => others.some((r) => keywordsOf(r).includes(w)));
  if (taken.length) return `${taken.join(", ")} is already used by another auto-reply.`;
  if (input.afterReplyId) {
    if (input.afterReplyId === id) return "A reply cannot need its own keyword first.";
    if (!others.some((r) => r.id === input.afterReplyId)) return "Choose a keyword that is on this page.";
    // no loop (A needs B, B needs A)
    let at: number | null = input.afterReplyId;
    for (let n = 0; at && n < 50; n++) {
      if (at === id) return "That makes a loop: each keyword would need the other first.";
      at = others.find((r) => r.id === at)?.afterReplyId ?? null;
    }
  }
  return null;
}

/** Save (add when id is null). Logged who and when (Eastern). */
export async function saveAutoReply(id: number | null, input: AutoReplyInput, userId: number | null, who: string | null): Promise<{ ok: boolean; message: string; id?: number }> {
  const bad = await checkAutoReply(input, id);
  if (bad) return { ok: false, message: bad };
  const channel = input.channel ?? "sms";
  const base = { keywords: input.keywords.split(",").map(normWord).filter(Boolean).join(", "), reply: input.reply.trim(), isCatalog: input.isCatalog, repeatAmount: input.repeatAmount, repeatUnit: input.repeatUnit, afterReplyId: channel === "sms" ? input.afterReplyId : null, afterAmount: input.afterAmount, afterUnit: input.afterUnit, channel, emailMatch: input.emailMatch ?? "subject", emailSubject: (input.emailSubject ?? "").trim(), activeHours: input.activeHours ?? "always", updatedAt: new Date(), updatedBy: userId, ...(input.fileId !== undefined ? { fileId: input.fileId } : {}) };
  let before: AutoReply | null = null;
  let rowId = id;
  if (id) {
    [before] = await db.select().from(schema.smsAutoReplies).where(eq(schema.smsAutoReplies.id, id)).limit(1);
    if (!before) return { ok: false, message: "That auto-reply is gone." };
  }
  // New or changed words wait for the Owner's approval: saved Off. Words already approved can be switched On here.
  const wordsApproved = Boolean(before && before.approvedText !== null && before.approvedText === approvalKey(base));
  const values = { ...base, enabled: wordsApproved ? input.enabled : false };
  if (id) await db.update(schema.smsAutoReplies).set(values).where(eq(schema.smsAutoReplies.id, id));
  else rowId = (await db.insert(schema.smsAutoReplies).values(values).returning())[0].id;
  await db.insert(schema.auditLog).values({ userId, action: id ? "sms_auto_reply.updated" : "sms_auto_reply.added", entityType: "sms_auto_reply", entityId: String(rowId), before: before as never, after: { ...values, updatedAt: undefined, by: who, at: eastern() } as never });
  return { ok: true, message: wordsApproved ? (id ? "Saved." : "Added.") : `${id ? "Saved" : "Added"}. It stays Off, waiting for the Owner's approval of the words: switch it On to approve them.`, id: rowId! };
}

/** The Owner's On | Off: On approves the reply's exact words (logged who and when); Off stops it. */
export async function setAutoReplyOn(id: number, on: boolean, userId: number | null, who: string | null) {
  const [r] = await db.select().from(schema.smsAutoReplies).where(eq(schema.smsAutoReplies.id, id)).limit(1);
  if (!r) return { ok: false, message: "That auto-reply is gone." };
  const set = on ? { enabled: true, approvedText: approvalKey(r), approvedAt: new Date(), approvedBy: userId } : { enabled: false };
  await db.update(schema.smsAutoReplies).set(set).where(eq(schema.smsAutoReplies.id, id));
  await db.insert(schema.auditLog).values({ userId, action: on ? "auto_reply.on_approved" : "auto_reply.off", entityType: "sms_auto_reply", entityId: String(id), after: { words: on ? approvalKey(r) : undefined, by: who, at: eastern() } as never });
  return { ok: true, message: on ? "On. The words are approved and the reply is live." : "Off." };
}

/** Delete (only by the Owner's own click). Logged; a reply that needed it no longer needs anything. */
export async function deleteAutoReply(id: number, userId: number | null, who: string | null) {
  const [before] = await db.select().from(schema.smsAutoReplies).where(eq(schema.smsAutoReplies.id, id)).limit(1);
  if (!before) return;
  await db.delete(schema.smsAutoReplies).where(eq(schema.smsAutoReplies.id, id));
  await db.update(schema.smsAutoReplies).set({ afterReplyId: null }).where(eq(schema.smsAutoReplies.afterReplyId, id));
  await db.insert(schema.auditLog).values({ userId, action: "sms_auto_reply.deleted", entityType: "sms_auto_reply", entityId: String(id), before: before as never, after: { by: who, at: eastern() } });
}

/** Messages of this number that an auto-reply already answered (for the staff inbox). */
export async function answeredInbound(ids: number[]) {
  if (!ids.length) return [];
  return db.select({ id: schema.messages.id }).from(schema.messages).where(and(inArray(schema.messages.id, ids), like(schema.messages.event, "auto_reply%")));
}
