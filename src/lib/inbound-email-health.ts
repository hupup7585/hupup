import { timingSafeEqual } from "node:crypto";
import { and, desc, eq, gte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { inboundEmailSecret } from "@/lib/signed-link";
import { dualDateTime } from "@/lib/dual-date";

/**
 * info@ mail health (Hark for Abraham, Dec 1, 2026, Other bug 1): INBOUND_EMAIL_SECRET may not be set in Vercel, so
 * info@ mail could silently never reach Admin > Inbox (and the "Catalog" auto-reply never fire). Both inbound routes
 * check the Worker's secret here: every refusal is logged loudly (console.error, which shows in Vercel's runtime logs)
 * and kept in the activity log (at most once per 10 minutes per reason), and Admin > Inbox shows a warning.
 * Nothing secret is logged or stored: only which route, why (missing or mismatch) and whether a header came at all.
 */

export const INBOUND_REFUSED_ACTION = "inbound_email.refused";
const RECORD_EVERY_MS = 10 * 60 * 1000;
const WARN_FOR_MS = 7 * 24 * 3600 * 1000;

/** Where the site's inbound secret comes from: set in Vercel, made from AUTH_SECRET, or missing (no mail can come in). */
export type InboundSecretSource = "set" | "derived" | "missing";
export function inboundSecretSource(env: Record<string, string | undefined> = process.env): InboundSecretSource {
  if (env.INBOUND_EMAIL_SECRET) return "set";
  return env.AUTH_SECRET ? "derived" : "missing";
}

export type InboundRefusal = "missing" | "mismatch";

/** Checks the Worker's x-inbound-secret header. "missing" = the site has no secret at all; "mismatch" = wrong or no header. */
export function inboundSecretProblem(got: string | null, env: Record<string, string | undefined> = process.env): InboundRefusal | null {
  const secret = inboundEmailSecret(env);
  if (!secret) return "missing";
  const g = got ?? "";
  if (g.length !== secret.length || !timingSafeEqual(Buffer.from(g), Buffer.from(secret))) return "mismatch";
  return null;
}

/**
 * Audit (Dec 1, 2026): the inbound routes are public, so a flood of refused requests must not wake the free Neon
 * database every time. Each server instance remembers when it last recorded each reason and skips the database for
 * 10 minutes after that (the database check below still keeps one row per 10 minutes across instances).
 */
const lastRecorded = new Map<InboundRefusal, number>();
export function resetInboundRefusalMemory() {
  lastRecorded.clear();
}

/** Logs and records a refused inbound request. Never throws (the Worker still gets its 403). */
export async function recordInboundRefusal(route: string, reason: InboundRefusal, headerPresent: boolean, now = new Date()) {
  const why =
    reason === "missing"
      ? "the site has no inbound secret (INBOUND_EMAIL_SECRET and AUTH_SECRET are both empty in Vercel)"
      : `the Cloudflare email Worker's secret does not match the site's (${headerPresent ? "wrong secret" : "no secret header sent"}; site secret ${inboundSecretSource() === "set" ? "from INBOUND_EMAIL_SECRET" : "made from AUTH_SECRET"})`;
  console.error(`[inbound email] REFUSED at ${route}: ${why}. This email did not reach Admin > Inbox.`);
  const prev = lastRecorded.get(reason);
  if (prev !== undefined && now.getTime() - prev >= 0 && now.getTime() - prev < RECORD_EVERY_MS) return; // no database wake
  lastRecorded.set(reason, now.getTime());
  try {
    const since = new Date(now.getTime() - RECORD_EVERY_MS);
    const recent = await db
      .select({ id: schema.auditLog.id, after: schema.auditLog.after })
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.action, INBOUND_REFUSED_ACTION), gte(schema.auditLog.createdAt, since)));
    if (recent.some((r) => (r.after as { reason?: string } | null)?.reason === reason)) return;
    await db.insert(schema.auditLog).values({ action: INBOUND_REFUSED_ACTION, entityType: "inbound_email", entityId: route, after: { route, reason, headerPresent }, createdAt: now });
  } catch {
    // the console line above is still in the logs
  }
}

/** For both inbound routes: null when the secret is right, otherwise the 403 to send back (after logging it). */
export async function refuseBadInboundSecret(req: Request, route: string): Promise<Response | null> {
  const got = req.headers.get("x-inbound-secret");
  const problem = inboundSecretProblem(got);
  if (!problem) return null;
  await recordInboundRefusal(route, problem, Boolean(got));
  return new Response("Forbidden", { status: 403 });
}

export type InboundEmailHealth = {
  source: InboundSecretSource;
  lastRefusedAt: Date | null;
  lastRefusedReason: InboundRefusal | null;
  lastReceivedAt: Date | null;
  /** Shown in Admin > Inbox when info@ mail is not getting through; null when nothing is wrong. */
  warning: string | null;
};

export async function inboundEmailHealth(env: Record<string, string | undefined> = process.env, now = new Date()): Promise<InboundEmailHealth> {
  const source = inboundSecretSource(env);
  const [refused] = await db
    .select({ at: schema.auditLog.createdAt, after: schema.auditLog.after })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, INBOUND_REFUSED_ACTION), gte(schema.auditLog.createdAt, new Date(now.getTime() - WARN_FOR_MS))))
    .orderBy(desc(schema.auditLog.createdAt))
    .limit(1)
    .catch(() => []);
  const [received] = await db
    .select({ at: schema.inboxEmails.receivedAt })
    .from(schema.inboxEmails)
    .orderBy(desc(schema.inboxEmails.receivedAt))
    .limit(1)
    .catch(() => []);
  const lastRefusedAt = refused?.at ?? null;
  const lastRefusedReason = ((refused?.after as { reason?: InboundRefusal } | null)?.reason ?? null) as InboundRefusal | null;
  const lastReceivedAt = received?.at ?? null;
  let warning: string | null = null;
  if (source === "missing") {
    warning = "info@ email cannot reach this Inbox: the inbound email secret is missing (INBOUND_EMAIL_SECRET and AUTH_SECRET are both empty in Vercel). The Catalog auto-reply cannot run either.";
  } else if (lastRefusedAt && (!lastReceivedAt || lastReceivedAt.getTime() < lastRefusedAt.getTime())) {
    warning = `info@ email was refused on ${dualDateTime(lastRefusedAt)}: the Cloudflare email Worker's secret does not match the site's (${source === "set" ? "INBOUND_EMAIL_SECRET in Vercel" : "made from AUTH_SECRET, because INBOUND_EMAIL_SECRET is not set in Vercel"}). New email may not be reaching this Inbox, and the Catalog auto-reply does not run until they match.`;
  }
  return { source, lastRefusedAt, lastRefusedReason, lastReceivedAt, warning };
}
