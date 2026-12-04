import crypto from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { Role } from "@/lib/db/schema";

/*
 * New plan WF-8 / CA-1 / ED-1 (Abraham's rules, Dec 3, 2026, 1:39 PM ET): the staff contract /api/v1/staff for future
 * staff and driver apps. Contract only; no app is connected.
 *  - STAFF ONLY: a key belongs to one active staff member. No customer logins, no customer access.
 *  - Off by default (apiV1On): while off every /api/v1/staff call answers 404, as today.
 *  - Read only, plus the Deliveries screen's own stop steps (out for delivery, delivered, picked up, problem and the
 *    WF-8-7 extra steps), through the same logic and checks (src/lib/delivery-stop-steps.ts). Nothing here charges,
 *    refunds, voids or deletes; tests/api-v1-staff.test.ts checks the route code for it.
 *  - Keys: made and revoked by the Owner only (Settings, Staff App Keys). Kept only as a SHA-256 hash; the key itself is
 *    shown once. A revoked key is kept on record (revoked_at), never deleted.
 *  - Each key has a kind ("office" or "delivery") and a list of scopes. A delivery key, or any key of a person whose
 *    working role is Delivery, never gets money fields (new plan WF-38). Each scope also needs the same Admin screen tick
 *    (Staff > Roles) the person needs in Admin.
 *  - 60 calls a minute per key (in memory, per server instance). Every call that changes something is in the Activity log.
 */

export const API_V1_SWITCH = "apiV1On";
export const RATE_LIMIT_PER_MINUTE = 60;
export const KEY_PREFIX = "hupstaff_";

export type Scope = "orders:read" | "customers:read" | "quotes:read" | "availability:read" | "deliveries:read" | "deliveries:write";
export type KeyKind = "office" | "delivery";

/** Every scope, its Title Case label for the Owner's page, the kinds that may hold it and the Admin screens it needs. */
export const SCOPES: Record<Scope, { label: string; kinds: KeyKind[]; screens: string[] }> = {
  "deliveries:read": { label: "See Delivery and Pickup Stops", kinds: ["office", "delivery"], screens: ["/admin/deliveries"] },
  "deliveries:write": { label: "Mark Stop Steps (Out, Delivered, Picked Up, Problem)", kinds: ["office", "delivery"], screens: ["/admin/deliveries"] },
  "orders:read": { label: "See Orders", kinds: ["office", "delivery"], screens: ["/admin/orders"] },
  "availability:read": { label: "See Availability", kinds: ["office", "delivery"], screens: ["/admin/calendar", "/admin/pos", "/admin/orders", "/admin/units"] },
  "quotes:read": { label: "See Quotes", kinds: ["office"], screens: ["/admin/pos"] },
  "customers:read": { label: "See Customers", kinds: ["office"], screens: ["/admin/customers"] },
};
export const ALL_SCOPES = Object.keys(SCOPES) as Scope[];
export const isScope = (s: unknown): s is Scope => typeof s === "string" && Object.hasOwn(SCOPES, s);

export async function apiV1On(): Promise<boolean> {
  try {
    const { getSettings } = await import("@/lib/settings");
    return ((await getSettings()) as unknown as Record<string, unknown>)[API_V1_SWITCH] === true;
  } catch {
    return false;
  }
}

/* ---------- keys ---------- */

export const hashKey = (key: string) => crypto.createHash("sha256").update(key, "utf8").digest("hex");

/** A new random key (shown to the Owner once, never stored or logged). */
export function newKey(): string {
  return KEY_PREFIX + crypto.randomBytes(24).toString("base64url");
}

export type KeyListRow = { id: number; userId: number; staffName: string | null; label: string; kind: KeyKind; scopes: string[]; keyPrefix: string; createdAt: Date; lastUsedAt: Date | null; revokedAt: Date | null };

export async function listStaffKeys(): Promise<KeyListRow[]> {
  const rows = await db
    .select({ k: schema.staffApiKeys, staffName: schema.adminUsers.name })
    .from(schema.staffApiKeys)
    .leftJoin(schema.adminUsers, eq(schema.adminUsers.id, schema.staffApiKeys.userId))
    .orderBy(desc(schema.staffApiKeys.createdAt), desc(schema.staffApiKeys.id));
  return rows.map(({ k, staffName }) => ({ id: k.id, userId: k.userId, staffName, label: k.label, kind: k.kind, scopes: k.scopes ?? [], keyPrefix: k.keyPrefix, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt, revokedAt: k.revokedAt }));
}

/** Make a key for one active staff member. Returns the key once; only its hash is saved. Logged (never the key). */
export async function createStaffKey(input: { userId: number; label: string; kind: string; scopes: string[] }, byUserId: number | null): Promise<{ ok: true; id: number; key: string } | { ok: false; message: string }> {
  const label = String(input.label ?? "").trim().slice(0, 80);
  if (!label) return { ok: false, message: "Give the key a name, like the phone it is for." };
  const kind: KeyKind = input.kind === "office" ? "office" : "delivery";
  const [u] = await db.select({ id: schema.adminUsers.id, active: schema.adminUsers.active, role: schema.adminUsers.role }).from(schema.adminUsers).where(eq(schema.adminUsers.id, Number(input.userId))).limit(1);
  if (!u || !u.active) return { ok: false, message: "Choose an active staff member." };
  const scopes = [...new Set((input.scopes ?? []).filter(isScope))].filter((s) => SCOPES[s].kinds.includes(kind));
  if (!scopes.length) return { ok: false, message: "Tick at least one thing the key may do." };
  const key = newKey();
  const [row] = await db
    .insert(schema.staffApiKeys)
    .values({ userId: u.id, label, kind, scopes, keyPrefix: key.slice(0, KEY_PREFIX.length + 4), keyHash: hashKey(key), createdBy: byUserId })
    .returning({ id: schema.staffApiKeys.id });
  await db.insert(schema.auditLog).values({ userId: byUserId, action: "api_v1.key_created", entityType: "staff_api_key", entityId: String(row.id), after: { staffUserId: u.id, label, kind, scopes } });
  return { ok: true, id: row.id, key };
}

/** Revoke a key at once. It stays on record. Logged. */
export async function revokeStaffKey(id: number, byUserId: number | null): Promise<boolean> {
  const done = await db
    .update(schema.staffApiKeys)
    .set({ revokedAt: new Date(), revokedBy: byUserId })
    .where(and(eq(schema.staffApiKeys.id, id), isNull(schema.staffApiKeys.revokedAt)))
    .returning({ id: schema.staffApiKeys.id, label: schema.staffApiKeys.label });
  if (!done.length) return false;
  await db.insert(schema.auditLog).values({ userId: byUserId, action: "api_v1.key_revoked", entityType: "staff_api_key", entityId: String(id), after: { label: done[0].label } });
  return true;
}

/* ---------- rate limit (in memory, per key) ---------- */

const windows = new Map<number, { start: number; count: number }>();

/** True when this call is within the key's 60 a minute; otherwise the seconds to wait. */
export function takeCall(keyId: number, now = Date.now(), limit = RATE_LIMIT_PER_MINUTE): { ok: true } | { ok: false; retryAfter: number } {
  const w = windows.get(keyId);
  if (!w || now - w.start >= 60_000) {
    windows.set(keyId, { start: now, count: 1 });
    if (windows.size > 5000) for (const [k, v] of windows) if (now - v.start >= 60_000) windows.delete(k);
    return { ok: true };
  }
  if (w.count >= limit) return { ok: false, retryAfter: Math.max(1, Math.ceil((w.start + 60_000 - now) / 1000)) };
  w.count++;
  return { ok: true };
}
export function resetRateLimits() {
  windows.clear();
}

/* ---------- who is calling ---------- */

export type ApiCaller = {
  keyId: number;
  scopes: Scope[];
  /** "delivery" when the key is a delivery key or the person's working role is Delivery: never money fields */
  kind: KeyKind;
  staff: { userId: number; role: Role; name: string };
  ip: string | null;
  userAgent: string | null;
};

const json = (body: unknown, status: number, extra: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex", ...extra } });
export const notAvailable = () => json({ error: "not available" }, 404);

function keyFrom(req: Request): string | null {
  const auth = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(\S+)$/i.exec(auth.trim());
  const k = m?.[1] ?? req.headers.get("x-api-key")?.trim() ?? "";
  return k.startsWith(KEY_PREFIX) && k.length <= 128 ? k : null;
}

/** The person's working role, as Admin works it out (auth.ts workingRole): a role with only Deliveries and Tasks is Delivery. */
async function workingRole(userId: number, saved: Role): Promise<Role> {
  if (saved === "owner") return saved;
  try {
    const { permsFor } = await import("@/lib/staff-perms");
    const { baseFor } = await import("@/lib/permissions");
    const p = await permsFor({ userId, role: saved });
    return p ? baseFor(p) : saved;
  } catch {
    return saved;
  }
}

/** The key's caller, or the answer to send (401 no or wrong key, revoked key or inactive person; 429 too many calls). */
export async function callerFor(req: Request): Promise<{ ok: true; caller: ApiCaller } | { ok: false; res: Response }> {
  const unauthorized = json({ error: "a valid staff key is needed" }, 401, { "WWW-Authenticate": 'Bearer realm="hupup-staff"' });
  const key = keyFrom(req);
  if (!key) return { ok: false, res: unauthorized };
  const [k] = await db.select().from(schema.staffApiKeys).where(eq(schema.staffApiKeys.keyHash, hashKey(key))).limit(1);
  if (!k || k.revokedAt) return { ok: false, res: unauthorized };
  const [u] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, k.userId)).limit(1);
  if (!u?.active) return { ok: false, res: unauthorized };
  // New plan WF-13-6: an account whose access ended can't use a key either (while supportAccessOn is on)
  if (u.accessExpiresAt && u.accessExpiresAt <= new Date() && (await (await import("@/lib/staff-access")).supportAccessOn())) return { ok: false, res: unauthorized };
  const limited = takeCall(k.id);
  if (!limited.ok) return { ok: false, res: json({ error: "too many calls; try again shortly" }, 429, { "Retry-After": String(limited.retryAfter) }) };
  const role = await workingRole(u.id, u.role);
  // O8: the Secretary only from the allowed internet addresses, as in Admin (the Owner and drivers always may)
  if (!(await (await import("@/lib/ip-allow")).staffIpOk(role).catch(() => true))) return { ok: false, res: json({ error: "not allowed from this internet address" }, 403) };
  if (!k.lastUsedAt || Date.now() - k.lastUsedAt.getTime() > 60_000) await db.update(schema.staffApiKeys).set({ lastUsedAt: new Date() }).where(eq(schema.staffApiKeys.id, k.id)).catch(() => undefined);
  const ip = req.headers.get("x-real-ip")?.trim() || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
  return {
    ok: true,
    caller: {
      keyId: k.id,
      scopes: (k.scopes ?? []).filter(isScope).filter((s) => SCOPES[s].kinds.includes(k.kind)),
      kind: k.kind === "delivery" || role === "delivery" ? "delivery" : "office",
      staff: { userId: u.id, role, name: u.name },
      ip,
      userAgent: req.headers.get("user-agent")?.slice(0, 300) ?? null,
    },
  };
}

/** The scope on the key and the same Admin screen tick the person needs in Admin (Staff > Roles). Null = allowed. */
export async function scopeRefusal(c: ApiCaller, scope: Scope): Promise<Response | null> {
  if (!c.scopes.includes(scope) || !SCOPES[scope].kinds.includes(c.kind)) return json({ error: `this key may not use ${scope}` }, 403);
  const { canAny } = await import("@/lib/staff-perms");
  if (!(await canAny({ userId: c.staff.userId, role: c.staff.role }, SCOPES[scope].screens))) return json({ error: `this staff member's role has no access to ${scope}` }, 403);
  return null;
}

/** One Activity log row for a call that changes something (never the key itself). */
export async function auditCall(c: ApiCaller, action: string, entity: { type: string; id: string }, after: Record<string, unknown>) {
  await db.insert(schema.auditLog).values({ userId: c.staff.userId, action: `api_v1.${action}`, entityType: entity.type, entityId: entity.id, after: { ...after, keyId: c.keyId, via: "api_v1" }, ip: c.ip, userAgent: c.userAgent });
}

type Handler<P> = (c: ApiCaller, req: Request, params: P) => Promise<Response>;

/**
 * Every /api/v1/staff route goes through this: the switch (404 while off), the key (401), the rate limit (429), the
 * scope and Admin tick (403), then the handler. Errors never show details.
 */
export function staffRoute<P = Record<string, string>>(scope: Scope, handler: Handler<P>) {
  return async (req: Request, ctx?: { params?: Promise<P> | P }): Promise<Response> => {
    if (!(await apiV1On())) return notAvailable();
    const who = await callerFor(req);
    if (!who.ok) return who.res;
    const refused = await scopeRefusal(who.caller, scope);
    if (refused) return refused;
    try {
      const params = ((await ctx?.params) ?? {}) as P;
      return await handler(who.caller, req, params);
    } catch (e) {
      console.error("[api v1 staff]", (e as Error).message);
      return json({ error: "something went wrong" }, 500);
    }
  };
}

/* ---------- offline sync safety (Main proof ED-25, Driver App p5 §14; switch apiOfflineSyncOn, Off = today) ---------- */

/** Whether the staff app's offline safety is on: one-time keys and the "changed since" check. Off = both ignored. */
export async function offlineSyncOn(): Promise<boolean> {
  try {
    const { getSettings } = await import("@/lib/settings");
    const v = ((await getSettings()) as unknown as Record<string, unknown>).apiOfflineSyncOn;
    return v === true || v === "true";
  } catch {
    return false;
  }
}

const IDEM_KEY = /^[A-Za-z0-9_.:-]{8,100}$/;

/**
 * A change sent with an Idempotency-Key header is done once: the same key again (a phone resending after bad signal)
 * gets the first answer back, marked Idempotent-Replayed, and nothing is recorded twice. The key is kept per staff
 * member. The same key with a different request is refused (422). Without the header, or while the switch is Off, the
 * call runs as today.
 */
export async function idempotent(c: ApiCaller, req: Request, route: string, bodyText: string, run: () => Promise<Response>): Promise<Response> {
  const raw = req.headers.get("idempotency-key")?.trim();
  if (!raw || !(await offlineSyncOn())) return run();
  if (!IDEM_KEY.test(raw)) return json({ error: "Idempotency-Key: 8 to 100 letters, numbers, dots, colons, - or _" }, 400);
  const key = `${c.staff.userId}:${raw}`;
  const requestHash = crypto.createHash("sha256").update(`${route}\n${bodyText}`, "utf8").digest("hex");
  const claimed = await db.insert(schema.apiIdempotency).values({ key, userId: c.staff.userId, route, requestHash, status: 0, response: {} }).onConflictDoNothing().returning({ key: schema.apiIdempotency.key });
  if (!claimed.length) {
    const [prev] = await db.select().from(schema.apiIdempotency).where(eq(schema.apiIdempotency.key, key)).limit(1);
    if (!prev || prev.requestHash !== requestHash) return json({ error: "this Idempotency-Key was already used for a different request" }, 422);
    if (prev.status === 0) return json({ error: "the first copy of this request is still being worked on; try again shortly" }, 409, { "Retry-After": "2" });
    return json(prev.response, prev.status, { "Idempotent-Replayed": "true" });
  }
  const res = await run();
  let body: Record<string, unknown> = {};
  try {
    body = (await res.clone().json()) as Record<string, unknown>;
  } catch {}
  await db.update(schema.apiIdempotency).set({ status: res.status, response: body }).where(eq(schema.apiIdempotency.key, key));
  return res;
}

/**
 * A change made offline names the order's last change time the phone saw (baseUpdatedAt). When the office changed the
 * order after that (for example a cancellation), the phone's change is refused (409) with when it changed, so a later
 * office change is never overwritten. Null = fine (no base given, or the switch is Off).
 */
export async function staleChange(orderId: number, base: unknown): Promise<Response | null> {
  if (base === undefined || base === null || base === "" || !(await offlineSyncOn())) return null;
  const t = typeof base === "string" ? Date.parse(base) : NaN;
  if (Number.isNaN(t)) return json({ error: "baseUpdatedAt must be a date and time" }, 400);
  const [o] = await db.select({ updatedAt: schema.orders.updatedAt, status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o?.updatedAt || o.updatedAt.getTime() <= t) return null;
  return json({ error: "the order was changed after this phone last saw it; review it first", changedAt: o.updatedAt.toISOString(), status: o.status }, 409);
}

export const ok = (body: unknown) => json({ version: 1, ...(body as object) }, 200);
export const bad = (error: string, status = 400) => json({ error }, status);
export const isISODate = (s: string | null): s is string => Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`)) && new Date(`${s}T12:00:00Z`).toISOString().startsWith(s));
