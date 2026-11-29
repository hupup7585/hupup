import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Website catalog request (Abraham, Nov 18, 2026, approved): "Or text CATALOG to (845) 415-7585." and an
 * "Email me the catalog" box. Shown on the preview site until Abraham approves the screenshot.
 */
export const WEBSITE_CATALOG_FORM_LIVE_APPROVED = true; // Abraham approved the card, Nov 19, 2026
export const websiteCatalogFormShown = (env: Record<string, string | undefined> = process.env) => WEBSITE_CATALOG_FORM_LIVE_APPROVED || env.VERCEL_ENV !== "production";
/** The card is shown and its two boxes work: approved (above) and switched on in Admin (website Phase W4, on to start). */
export async function catalogCardOn(env: Record<string, string | undefined> = process.env): Promise<boolean> {
  if (!websiteCatalogFormShown(env)) return false;
  const { getSettings } = await import("@/lib/settings");
  return (await getSettings()).siteCatalogCardOn !== false;
}

export { CATALOG_EMAIL_BUTTON, CATALOG_TEXT_BUTTON, CATALOG_FORM_DRAFT } from "@/lib/catalog-request-copy";

export const validCatalogEmail = (e: string) => /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]{2,}$/.test(e.trim()) && e.trim().length <= 200;

/** Once per email address per day (from the audit log of catalog sends). */
export async function catalogEmailedToday(email: string, now = new Date(), exec: typeof db = db): Promise<boolean> {
  const rows = await exec
    .select({ id: schema.auditLog.id })
    .from(schema.auditLog)
    // Extra check E4 (Nov 27, 2026): only a catalog that really went out counts; a failed try can be asked for again
    // (deep check Nov 29 14:58 V1: one still being sent counts too, for 15 minutes)
    .where(
      and(
        eq(schema.auditLog.action, "catalog.website_request"),
        eq(schema.auditLog.entityId, email.toLowerCase()),
        gte(schema.auditLog.createdAt, new Date(now.getTime() - 24 * 3600_000)),
        sql`((${schema.auditLog.after}->>'sent') = 'true' or ((${schema.auditLog.after}->>'sent') = 'pending' and ${schema.auditLog.createdAt} >= ${new Date(now.getTime() - PENDING_EMAIL_MS)}))`,
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/**
 * Abuse limit for the two website catalog boxes: at most this many catalog sends (email and text together) from one
 * internet address in 24 hours, so a robot cannot text or email the catalog to many numbers and addresses (each text
 * costs money). People asking once or twice never reach it.
 */
export const MAX_CATALOG_REQUESTS_PER_IP_PER_DAY = 10;
export const CATALOG_REQUEST_ACTIONS = ["catalog.website_request", "catalog.website_text_request"] as const;

/** True when this internet address already used up today's catalog sends (no address known: never limited). */
export async function catalogIpLimitReached(ip: string | null, now = new Date(), exec: typeof db = db, limitIn?: number): Promise<boolean> {
  if (!ip) return false;
  const limit = limitIn ?? (await catalogIpLimit());
  const [row] = await exec
    .select({ n: sql<number>`count(*)` })
    .from(schema.auditLog)
    .where(and(inArray(schema.auditLog.action, [...CATALOG_REQUEST_ACTIONS]), eq(schema.auditLog.ip, ip), gte(schema.auditLog.createdAt, new Date(now.getTime() - 24 * 3600_000))));
  return Number(row?.n ?? 0) >= limit;
}

/** website Phase W4: the number of catalog sends per address per day is an Admin setting (10 to start, as before). */
async function catalogIpLimit(): Promise<number> {
  const { getSettings } = await import("@/lib/settings");
  const n = Math.round(Number((await getSettings()).siteCatalogSendsPerAddressPerDay));
  return Number.isFinite(n) && n >= 1 && n <= 100 ? n : MAX_CATALOG_REQUESTS_PER_IP_PER_DAY;
}

/** A catalog email still being sent (claimed less than 15 minutes ago) counts as sent today, so two at once send one. */
const PENDING_EMAIL_MS = 15 * 60_000;

/**
 * Deep check Nov 29 14:58 V1: the per-address limit and the once-a-day email check are taken under a lock on the
 * internet address (and the email), and the request row is written as "pending" before anything is sent, so 30
 * requests at once from one address send at most the limit (each catalog text costs money), and the same email twice
 * at once gets one catalog. Returns the pending row's id, or why nothing may be sent. `finishCatalogClaim` fills in
 * the result.
 */
export async function claimCatalogSend(opts: { kind: "email" | "text"; entityId: string; ip: string | null; userAgent?: string | null; now?: Date }): Promise<{ id: number } | { refused: "again" | "limit" }> {
  const now = opts.now ?? new Date();
  const action = opts.kind === "email" ? "catalog.website_request" : "catalog.website_text_request";
  const limit = await catalogIpLimit(); // read before the lock (settings use their own connection)
  return db.transaction(async (tx) => {
    const exec = tx as unknown as typeof db;
    if (opts.ip) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"catalog-ip:" + opts.ip}))`);
    if (opts.kind === "email") {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"catalog-web-email:" + opts.entityId}))`);
      if (await catalogEmailedToday(opts.entityId, now, exec)) return { refused: "again" as const };
    }
    if (await catalogIpLimitReached(opts.ip, now, exec, limit)) return { refused: "limit" as const };
    const [row] = await tx
      .insert(schema.auditLog)
      .values({ action, entityType: opts.kind === "email" ? "email" : "phone", entityId: opts.entityId, ip: opts.ip, userAgent: opts.userAgent ?? null, after: { sent: "pending" } })
      .returning({ id: schema.auditLog.id });
    return { id: row.id };
  });
}

/** The pending row gets the send's result (what used to be inserted after the send). */
export async function finishCatalogClaim(id: number, after: Record<string, unknown>) {
  await db.update(schema.auditLog).set({ after }).where(eq(schema.auditLog.id, id));
}

/** The visitor's internet address, or null outside a web request. */
export async function requestIp(): Promise<{ ip: string | null; userAgent: string | null; referer: string | null }> {
  try {
    const { headers } = await import("next/headers");
    const h = await headers();
    return {
      ip: (h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || null,
      userAgent: h.get("user-agent")?.slice(0, 500) || null,
      referer: h.get("referer")?.slice(0, 500) || null,
    };
  } catch {
    return { ip: null, userAgent: null, referer: null }; // outside a web request (tests)
  }
}
