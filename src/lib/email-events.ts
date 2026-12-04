import { createHmac, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Phase 1 item O47 (Website-First p8 §9 "SPF, DKIM, DMARC, bounce/complaint handling and suppression"; Complete Rental
 * System p12 §11.3 "monitor bounce, complaint and suppression lists", p15 §18; checklist 509 "email delivery status").
 *
 * Resend tells us what happened to each email (delivered, bounced, marked as spam, delayed) by a signed notice to
 * /api/email/events. Each notice is kept (never deleted). System status shows the addresses with problems. With the
 * switch "emailSkipBadAddresses" on (off by default, as today), no email goes to an address that bounced or marked us
 * as spam, until the Owner clears it (a "cleared" line, not a delete). Sign-in codes always go.
 * Setup (free): in Resend, Webhooks, add https://<site>/api/email/events and put its signing secret in Vercel as
 * RESEND_WEBHOOK_SECRET. Without it the address refuses every notice.
 */
export const PROBLEM_TYPES = new Set(["email.bounced", "email.complained"]);
export const SHOWN_TYPES = ["email.bounced", "email.complained", "email.delivery_delayed", "email.failed"];

/** Resend signs notices the Svix way: HMAC-SHA256 of "id.timestamp.body", base64, with the whsec_ secret. */
export function noticeSigned(secret: string, h: { id: string | null; timestamp: string | null; signature: string | null }, body: string, now = Date.now()): boolean {
  if (!secret || !h.id || !h.timestamp || !h.signature) return false;
  const ts = Number(h.timestamp);
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > 5 * 60) return false; // a replayed old notice is refused
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const want = createHmac("sha256", key).update(`${h.id}.${h.timestamp}.${body}`).digest();
  return h.signature.split(" ").some((part) => {
    const [, sig] = part.split(",");
    const got = Buffer.from(sig ?? "", "base64");
    return got.length === want.length && timingSafeEqual(got, want);
  });
}

type Notice = { type?: string; data?: { to?: string[] | string; subject?: string; bounce?: { type?: string; message?: string; subType?: string } } };

/** Plan O48: "opened" and "clicked" notices, kept only while the switch emailReadReceiptsOn is on (off by default). */
export const READ_TYPES = ["email.opened", "email.clicked"];
async function readReceiptsOn(): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  return ((await getSettings()) as unknown as Record<string, unknown>).emailReadReceiptsOn === true;
}

/** Keep one notice (the same notice twice is kept once). An open or click is not kept while read receipts are off. */
export async function keepNotice(noticeId: string, n: Notice) {
  if (READ_TYPES.includes(String(n.type)) && !(await readReceiptsOn())) return 0;
  const to = Array.isArray(n.data?.to) ? n.data!.to : n.data?.to ? [n.data.to] : [];
  const detail = n.data?.bounce ? [n.data.bounce.type, n.data.bounce.subType, n.data.bounce.message].filter(Boolean).join(": ").slice(0, 300) : null;
  let kept = 0;
  for (const [i, email] of to.entries()) {
    const r = await db
      .insert(schema.emailEvents)
      .values({ noticeId: `${noticeId}#${i}`, type: String(n.type ?? "unknown"), email: email.trim().toLowerCase(), subject: n.data?.subject?.slice(0, 200) ?? null, detail })
      .onConflictDoNothing()
      .returning({ id: schema.emailEvents.id });
    kept += r.length;
  }
  return kept;
}

/** The address's open problem (bounced or spam), or null when none or the Owner cleared it since. */
export async function addressProblem(email: string): Promise<string | null> {
  const rows = await db
    .select({ type: schema.emailEvents.type, detail: schema.emailEvents.detail })
    .from(schema.emailEvents)
    .where(and(eq(schema.emailEvents.email, email.trim().toLowerCase()), inArray(schema.emailEvents.type, [...PROBLEM_TYPES, "cleared"])))
    .orderBy(desc(schema.emailEvents.at), desc(schema.emailEvents.id))
    .limit(50);
  // audit Dec 4 (Other): a temporary bounce (Resend "Transient": a full mailbox, a server busy for a while) does not
  // block the address; only a permanent (or unknown) bounce or a spam mark does
  const last = rows.find((r) => !(r.type === "email.bounced" && /^transient\b/i.test(r.detail ?? "")));
  if (!last || last.type === "cleared") return null;
  return last.type === "email.complained" ? "marked our email as spam" : "bounced";
}

/** Should sendEmail skip this address? Only with the switch on, never for sign-in codes. */
export async function skipBadAddress(email: string, kind?: string): Promise<string | null> {
  if (kind === "code") return null; // sign-in codes always go
  const { getSettings } = await import("@/lib/settings");
  if ((await getSettings()).emailSkipBadAddresses !== true) return null;
  return addressProblem(email);
}

/** Owner: take an address off the problem list (kept as a "cleared" line; nothing is deleted). */
export async function clearAddress(email: string, userId: number | null) {
  const e = email.trim().toLowerCase();
  await db.insert(schema.emailEvents).values({ noticeId: `cleared:${e}:${Date.now()}`, type: "cleared", email: e, detail: userId ? `cleared by staff ${userId}` : "cleared" });
}

/** System status: problem notices in the last 30 days, newest first. */
export async function recentProblems(now = new Date()) {
  const since = new Date(now.getTime() - 30 * 86_400_000);
  return db.select().from(schema.emailEvents).where(and(gte(schema.emailEvents.at, since), inArray(schema.emailEvents.type, SHOWN_TYPES))).orderBy(desc(schema.emailEvents.at)).limit(200);
}

/** System Status (plan O48): opens and clicks in the last 30 days, newest first (none while read receipts are off). */
export async function recentOpens(now = new Date()) {
  if (!(await readReceiptsOn())) return [];
  const since = new Date(now.getTime() - 30 * 86_400_000);
  return db.select().from(schema.emailEvents).where(and(gte(schema.emailEvents.at, since), inArray(schema.emailEvents.type, READ_TYPES))).orderBy(desc(schema.emailEvents.at)).limit(200);
}
