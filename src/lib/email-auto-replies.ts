import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { isCatalogSubject } from "@/lib/catalog-send";
import { activeNow, isLive, keywordsOf, listAutoReplies, normWord, repeatWindowMs, windowWords, type AutoReply } from "@/lib/sms-auto-replies";

/*
 * Email automatic replies to info@ (Abraham, Nov 30, 2026, 12:47 PM ET: "make sure we can every time add any automatic
 * reply for the email and sms messages"). The Owner's own replies from Admin > Automatic Replies (channel "email"):
 *  - trigger: the subject contains one of the words (any capitals; extra equal words separated by commas), or any email;
 *  - only while On with the Owner-approved words, and only in its active time (always, while closed, or Shabbos);
 *  - once per sender in its "do not send again" time; never to an automatic sender or our own address (no reply loops);
 *  - the built-in "Catalog" reply (subject Catalog, with the PDF) keeps answering first; a custom reply never doubles it.
 */
/** With no repeat window, the most automatic replies one sender gets in an hour (a reply loop stops here). */
export const LOOP_CAP = 5;
const NO_REPLY = /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounce[s]?|notifications?)(\+|@|\.|-)/i;

export function automaticSender(from: string, headers: Record<string, string | undefined> = {}): boolean {
  const auto = (headers["auto-submitted"] ?? "").toLowerCase();
  if (auto && auto !== "no") return true; // RFC 3834: never answer an automatic message
  if ((headers["precedence"] ?? "").match(/bulk|list|junk|auto_reply/i)) return true;
  // audit Dec 4 (Other): out-of-office and auto-responders that mark themselves only this way (no Auto-Submitted line)
  if (headers["x-autoreply"] || headers["x-autorespond"] || headers["x-autoresponder"]) return true;
  // Microsoft's "please do not answer this automatically" (All, OOF or AutoReply; DR and NDR alone are about bounces)
  if (/\b(all|oof|autoreply)\b/i.test(headers["x-auto-response-suppress"] ?? "")) return true;
  if (headers["list-id"] || headers["list-unsubscribe"]) return true;
  if (NO_REPLY.test(from)) return true;
  return from.toLowerCase().endsWith("@hupupattractions.com");
}

/**
 * Does the subject contain this word as a whole word (any capitals)? Deep check Nov 30 15:00 C7: a word inside another
 * word never counts (RENT is not in "current", BOOK is not in "Facebook"). A keyword of two words typed together
 * ("PRICELIST") matches the same words next to each other ("price list").
 */
export const subjectHas = (subject: string, kw: string) => {
  const words = subject.split(/[^A-Za-z0-9]+/).map(normWord).filter(Boolean);
  if (words.includes(kw)) return true;
  for (let i = 0; i < words.length; i++) {
    let joined = "";
    for (let j = i; j < words.length && joined.length < kw.length; j++) {
      joined += words[j];
      if (j > i && joined === kw) return true;
    }
  }
  return false;
};

/** The reply for this email: a live subject reply whose word is in the subject, else a live "any email" reply. */
export async function emailReplyFor(subject: string | null): Promise<AutoReply | null> {
  const live = (await listAutoReplies("email")).filter(isLive);
  const s = subject ?? "";
  return live.find((r) => r.emailMatch !== "any" && keywordsOf(r).some((k) => subjectHas(s, k))) ?? live.find((r) => r.emailMatch === "any") ?? null;
}

export async function handleEmailAutoReply(input: { from: string; subject: string | null; headers?: Record<string, string | undefined>; now?: Date; signed?: boolean }): Promise<{ replied: boolean; reason: string; replyId?: number }> {
  const now = input.now ?? new Date();
  const sender = input.from.trim().toLowerCase();
  if (!/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(sender)) return { replied: false, reason: "bad_sender" };
  if (automaticSender(sender, input.headers)) return { replied: false, reason: "automatic_sender" };
  // Q64 (Dec 2, 2026): only the senders the Owner trusts (Settings > Automatic Replies; "real" = today)
  const { senderTrusted } = await import("@/lib/email-auto-reply-trust");
  if (!(await senderTrusted(sender, Boolean(input.signed)))) return { replied: false, reason: "not_trusted" };
  if (isCatalogSubject(input.subject)) return { replied: false, reason: "catalog_builtin" };
  const r = await emailReplyFor(input.subject);
  if (!r) return { replied: false, reason: "no_reply" };
  if (!(await activeNow(r, now))) return { replied: false, reason: "not_active_now", replyId: r.id };
  const win = await repeatWindowMs(r);
  const key = `${r.id}:${sender}`;
  // one claim per sender and reply, under a lock (two emails at once send one reply)
  // Books deep check B-19 (Dec 3, 2026): the claim is in action_claims while the reply is sent (the activity log is
  // never deleted from); the "sent" line goes in the activity log once it is sent, and is what later emails check
  const { claimKey, releaseClaim } = await import("@/lib/action-claims");
  const claim = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`email-auto-reply:${key}`}))`);
    if (win > 0) {
      // O-14: the activity log is never deleted from; a claim whose send failed has an "email_auto_reply.failed" row
      const recent = await tx.execute(sql`SELECT 1 FROM audit_log s WHERE s.action = 'email_auto_reply.sent' AND s.entity_id = ${key} AND s.created_at > ${new Date(now.getTime() - win)} AND NOT EXISTS (SELECT 1 FROM audit_log f WHERE f.action = 'email_auto_reply.failed' AND f.entity_id = ${key} AND f.after->>'claimId' = s.id::text) LIMIT 1`);
      if (recent.rows.length) return null;
    }
    if (win <= 0) {
      // no repeat window: every email is answered, as before; audit Dec 4 (Other): a loop guard against an
      // auto-responder without any automatic mark: at most LOOP_CAP replies to one sender in an hour
      const n = await tx.execute(sql`SELECT count(*)::int AS n FROM audit_log WHERE action = 'email_auto_reply.sent' AND entity_id = ${key} AND created_at > ${new Date(now.getTime() - 3_600_000)}`);
      return Number((n.rows[0] as { n?: number } | undefined)?.n ?? 0) >= LOOP_CAP ? null : { id: 0 };
    }
    const id = await claimKey(tx, `email-auto-reply:${key}`, Math.ceil(win / 1000), now);
    return id ? { id } : null;
  });
  if (!claim) {
    console.log(`[email auto-reply] ${r.id}: not sent, repeat within ${windowWords(win)}`);
    return { replied: false, reason: "repeat", replyId: r.id };
  }
  const { sendEmail } = await import("@/lib/notify");
  const attachments: { filename: string; content: string }[] = [];
  if (r.isCatalog) {
    const { catalogPdfAttachment } = await import("@/lib/catalog-pdf");
    const pdf = await catalogPdfAttachment().catch(() => null);
    if (pdf) attachments.push(pdf);
  }
  if (r.fileId) {
    const [f] = await db.select().from(schema.messageFiles).where(eq(schema.messageFiles.id, r.fileId)).limit(1);
    if (f) {
      const { r2Get } = await import("@/lib/r2");
      const res = await r2Get(f.storageKey).catch(() => null);
      if (res?.ok) attachments.push({ filename: f.fileName ?? "attachment", content: Buffer.from(await res.arrayBuffer()).toString("base64") });
    }
  }
  const subject = r.emailSubject.trim() || `Re: ${(input.subject ?? "").trim() || "your email"}`;
  const res = await sendEmail(sender, subject, r.reply, attachments, { kind: "auto", headers: { "Auto-Submitted": "auto-replied" } });
  if (!res.sent) {
    if (claim.id) await releaseClaim(claim.id); // a failed send does not count as sent
    console.error(`[email auto-reply] ${r.id}: the send failed`);
    const owner = process.env.ADMIN_EMAIL;
    if (owner) await sendEmail(owner, "Automatic email reply failed to send", `The automatic reply "${keywordsOf(r)[0] ?? "Any email"}" could not be sent to ${sender}.${res.error ? ` ${res.error}` : ""}`).catch(() => null);
    return { replied: false, reason: "send_failed", replyId: r.id };
  }
  await db.insert(schema.auditLog).values({ action: "email_auto_reply.sent", entityType: "email_auto_reply", entityId: key, after: { subject: (input.subject ?? "").slice(0, 200) }, createdAt: now });
  console.log(`[email auto-reply] ${r.id}: answered`);
  return { replied: true, reason: "sent", replyId: r.id };
}
