import crypto from "node:crypto";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { signingSecret } from "@/lib/secret";

/**
 * Text sign-up phone check (Abraham, Nov 30, 2026, 10:14 PM and 10:16 PM ET, via Hark): a website text sign-up is saved
 * only after the person proves the number is theirs. The site texts a 6-digit code from the hotline; nothing is recorded
 * (no consent, no confirmation text, no offers) until the right code is typed on the page. Until then there is only a
 * pending row (audit_log "sms.web_signup_code") that ends after 10 minutes.
 *
 * Limits: 3 codes per number and 10 per internet address in an hour; 5 wrong tries end the code (a new one is needed).
 */
export const SIGNUP_CODE_ACTION = "sms.web_signup_code";
export const CODE_MINUTES = 10;
export const MAX_CODES_PER_PHONE_PER_HOUR = 3;
export const MAX_CODES_PER_IP_PER_HOUR = 10;
export const MAX_WRONG_TRIES = 5;

/** Long list C (Dec 3, 2026): the three limits are Admin numbers; 3, 10 and 5 = today. The 10 minutes stay fixed (the approved text says them). */
export async function codeLimits(): Promise<{ perPhone: number; perIp: number; tries: number }> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as Record<string, unknown>;
  const num = (v: unknown, d: number, lo: number, hi: number) => {
    const n = Math.round(Number(v ?? d));
    return Number.isFinite(n) && n >= lo && n <= hi ? n : d;
  };
  return { perPhone: num(s.signupCodesPerPhoneHour, MAX_CODES_PER_PHONE_PER_HOUR, 1, 20), perIp: num(s.signupCodesPerIpHour, MAX_CODES_PER_IP_PER_HOUR, 1, 100), tries: num(s.signupCodeWrongTries, MAX_WRONG_TRIES, 1, 20) };
}
/** Written on the consent record's response, so the consent log shows the number was proven. */
export const VERIFIED_BY_CODE = "verified by code";

/** The code text, Hark's exact words for Abraham (Nov 30, 2026, 10:14 PM ET): no links, no promotion. */
export const signupCodeSms = (code: string) => `Hup Up Attractions: Your code is ${code}. It expires in ${CODE_MINUTES} minutes.`;

export { PROMO_JOINED_LINE, SIGNUP_CODE_WORDS } from "@/lib/signup-code-copy";
import { SIGNUP_CODE_WORDS_APPROVED } from "@/lib/signup-code-copy";

/** The code check runs: always on preview and in tests; on the live site once Abraham approved the code box words. */
export function signupCodeActive(env: Record<string, string | undefined> = process.env): boolean {
  return SIGNUP_CODE_WORDS_APPROVED || env.VERCEL_ENV !== "production";
}

export type PendingSignUp = {
  status: "pending" | "verified" | "ended";
  codeHash: string;
  salt: string;
  expiresAt: string;
  tries: number;
  orders: boolean;
  promo: boolean;
  firstName: string;
  pageUrl: string;
};

const hashCode = (phone: string, salt: string, code: string) => crypto.createHmac("sha256", signingSecret()).update(`signup-code:${phone}:${salt}:${code}`).digest("hex");
const sameHash = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Counts the limits and writes the pending row under locks on the number and the internet address (so many requests at
 * the same moment can't all pass the count). Earlier codes for the number end: only the newest one works.
 * Returns the code to text, or "limit".
 */
export async function createSignUpCode(
  x: { phone: string; ip: string | null; userAgent: string | null; orders: boolean; promo: boolean; firstName: string; pageUrl: string },
  now = new Date(),
): Promise<{ code: string; id: number } | "limit"> {
  const since = new Date(now.getTime() - 3600 * 1000);
  const lim = await codeLimits();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"signup-code-phone:" + x.phone}))`);
    if (x.ip) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"signup-code-ip:" + x.ip}))`);
    const count = async (cond: ReturnType<typeof eq>) =>
      Number((await tx.select({ n: sql<number>`count(*)` }).from(schema.auditLog).where(and(eq(schema.auditLog.action, SIGNUP_CODE_ACTION), gt(schema.auditLog.createdAt, since), cond)))[0]?.n ?? 0);
    if ((await count(eq(schema.auditLog.entityId, x.phone))) >= lim.perPhone) return "limit" as const;
    if (x.ip && (await count(eq(schema.auditLog.ip, x.ip))) >= lim.perIp) return "limit" as const;
    // only the newest code works
    const open = await tx.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, SIGNUP_CODE_ACTION), eq(schema.auditLog.entityId, x.phone), sql`${schema.auditLog.after}->>'status' = 'pending'`));
    for (const r of open) await tx.update(schema.auditLog).set({ after: { ...(r.after as PendingSignUp), status: "ended", codeHash: "" } }).where(eq(schema.auditLog.id, r.id));
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
    const salt = crypto.randomBytes(12).toString("hex");
    const after: PendingSignUp = {
      status: "pending",
      codeHash: hashCode(x.phone, salt, code),
      salt,
      expiresAt: new Date(now.getTime() + CODE_MINUTES * 60 * 1000).toISOString(),
      tries: 0,
      orders: x.orders,
      promo: x.promo,
      firstName: x.firstName,
      pageUrl: x.pageUrl,
    };
    const [row] = await tx.insert(schema.auditLog).values({ action: SIGNUP_CODE_ACTION, entityType: "phone", entityId: x.phone, ip: x.ip, userAgent: x.userAgent, after, createdAt: now }).returning({ id: schema.auditLog.id });
    return { code, id: row.id };
  });
}

/** Ends a pending code (the text could not be sent). */
export async function endSignUpCode(id: number) {
  const [r] = await db.select().from(schema.auditLog).where(eq(schema.auditLog.id, id));
  if (r) await db.update(schema.auditLog).set({ after: { ...(r.after as PendingSignUp), status: "ended", codeHash: "" } }).where(eq(schema.auditLog.id, id));
}

export type CheckResult =
  | { ok: true; pending: PendingSignUp; ip: string | null; userAgent: string | null }
  | { ok: false; reason: "wrong" | "expired" | "too_many_tries" };

/**
 * Checks a typed code against the number's newest pending code, under a lock on the number. The right code marks it
 * verified (it can be used once); a wrong one counts a try, and the 5th wrong try ends the code.
 */
export async function checkSignUpCode(phone: string, typed: string, now = new Date()): Promise<CheckResult> {
  const code = typed.replace(/\D/g, "");
  const { tries: maxTries } = await codeLimits();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"signup-code-phone:" + phone}))`);
    const [r] = await tx
      .select()
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.action, SIGNUP_CODE_ACTION), eq(schema.auditLog.entityId, phone)))
      .orderBy(desc(schema.auditLog.id))
      .limit(1);
    const p = r?.after as PendingSignUp | undefined;
    if (!r || !p || p.status !== "pending") return { ok: false, reason: p?.status === "ended" && p.tries >= maxTries ? "too_many_tries" : "expired" } as const;
    if (new Date(p.expiresAt).getTime() <= now.getTime()) {
      await tx.update(schema.auditLog).set({ after: { ...p, status: "ended", codeHash: "" } }).where(eq(schema.auditLog.id, r.id));
      return { ok: false, reason: "expired" } as const;
    }
    if (code.length !== 6 || !sameHash(hashCode(phone, p.salt, code), p.codeHash)) {
      const tries = p.tries + 1;
      const ended = tries >= maxTries;
      await tx.update(schema.auditLog).set({ after: { ...p, tries, ...(ended ? { status: "ended", codeHash: "" } : {}) } }).where(eq(schema.auditLog.id, r.id));
      return { ok: false, reason: ended ? "too_many_tries" : "wrong" } as const;
    }
    const verified: PendingSignUp = { ...p, status: "verified", codeHash: "" };
    await tx.update(schema.auditLog).set({ after: { ...verified, verifiedAt: now.toISOString() } }).where(eq(schema.auditLog.id, r.id));
    return { ok: true, pending: verified, ip: r.ip, userAgent: r.userAgent } as const;
  });
}

/**
 * Website promotions sign-ups saved without a code (Abraham, Nov 30, 2026, 10:14 PM ET, item 7), from the two sign-up
 * forms (homepage and /text-alerts; the pay page's promotions box asks for a YES reply, which proves the number). Decision 17
 * (Nov 29, 2026, 10:53 PM ET) enrolled a website promotions box right away with no YES reply, so from then until the
 * code check went live a sign-up did not prove the number. Such a number gets no promotional text until it signs up
 * again with a code (or by JOIN, START or YES from the phone itself, which prove it).
 */
export const UNPROVEN_FROM = new Date("2026-11-30T03:53:00Z");

type Exec = Pick<typeof db, "select">;

/** The page a website consent came from is one of the two sign-up forms: the homepage or /text-alerts. */
export function isSignUpFormPage(pageUrl: string | null | undefined): boolean {
  if (!pageUrl) return false;
  try {
    const path = new URL(pageUrl).pathname.replace(/\/+$/, "");
    return path === "" || path === "/text-alerts";
  } catch {
    return false;
  }
}

/** The number's newest promotions sign-up is a website box from that window without a code. */
export async function unprovenWebPromo(phone: string, exec: Exec = db): Promise<boolean> {
  const [last] = await exec
    .select({ action: schema.smsConsents.action, source: schema.smsConsents.source, method: schema.smsConsents.method, response: schema.smsConsents.response, pageUrl: schema.smsConsents.pageUrl, createdAt: schema.smsConsents.createdAt })
    .from(schema.smsConsents)
    .where(and(eq(schema.smsConsents.phone, phone), eq(schema.smsConsents.scope, "marketing")))
    .orderBy(desc(schema.smsConsents.createdAt), desc(schema.smsConsents.id))
    .limit(1);
  if (!last || last.action !== "opt_in" || last.source !== "web" || last.method !== "checkbox") return false;
  // only the two sign-up forms (the homepage's Stay Informed and /text-alerts); the pay page's box needs a YES reply
  if (!isSignUpFormPage(last.pageUrl)) return false;
  if (new Date(last.createdAt).getTime() < UNPROVEN_FROM.getTime()) return false;
  return !String(last.response ?? "").includes(VERIFIED_BY_CODE) && !String(last.response ?? "").includes("verified by YES reply"); // W18: a YES reply proves it too
}

/** How many numbers are on the promotions list only through an unproven website sign-up (a count, no numbers). */
export async function countUnprovenWebPromos(exec: typeof db = db): Promise<number> {
  const rows = await exec
    .selectDistinct({ phone: schema.smsConsents.phone })
    .from(schema.smsConsents)
    .where(and(eq(schema.smsConsents.scope, "marketing"), eq(schema.smsConsents.source, "web"), gt(schema.smsConsents.createdAt, UNPROVEN_FROM)));
  let n = 0;
  for (const r of rows) if (await unprovenWebPromo(r.phone, exec)) n++;
  return n;
}
