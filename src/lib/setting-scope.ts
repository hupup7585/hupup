import { SETTING_DEFAULTS } from "@/lib/settings";
import type { Role } from "@/lib/db/schema";

/*
 * Deep check addendum (Abraham, Dec 2, 2026, 10:45 PM ET): for the Other section's switches and selectors, the Owner
 * may also set WHERE a choice applies (channels), WHEN (a date range, and "not on Shabbos or Yom Tov") and WHO besides
 * the Owner may change it (roles). Saved in the setting settingScopes (All Settings, Owner only). Outside its scope a
 * switch works as today (its default value). Nothing set = exactly today.
 */
export type Channel = "website" | "phone" | "text" | "admin";
export const CHANNELS: { id: Channel; label: string }[] = [
  { id: "website", label: "Website" },
  { id: "phone", label: "Phone line" },
  { id: "text", label: "Text replies" },
  { id: "admin", label: "Staff and Admin" },
];
export type Scope = { from?: string; to?: string; channels?: Channel[]; notOnRest?: boolean; roles?: Role[] };

/** The switches and selectors that take a scope, with the channels each one is used on. */
export const SCOPABLE: { key: string; label: string; channels: Channel[] }[] = [
  { key: "catalogTextMode", label: "Catalog by text: how it is sent", channels: ["phone", "text", "website", "admin"] },
  { key: "catalogTextMaxPictures", label: "Catalog by text: the most pictures", channels: ["phone", "text", "website", "admin"] },
  { key: "catalogJoinInvite", label: "Catalog by text: the JOIN invite", channels: ["phone", "text", "website", "admin"] },
  { key: "payBreakdownPickupLine", label: "Payment list: the pickup date", channels: [] },
  { key: "autoReplyTestWindow", label: "Text auto-replies in the test window", channels: [] },
  { key: "zoneSameChargeEmail", label: "Zone email when the charge is the same", channels: [] },
  { key: "helpReplyByApp", label: "The app answers HELP", channels: [] },
  { key: "dashboardJobHealth", label: "Scheduled jobs card on the Dashboard", channels: [] },
  { key: "geoGoogleOn", label: "Google address look-ups", channels: ["website", "phone", "admin"] },
  { key: "inboundQuietDays", label: "Days without email before the warning", channels: [] },
  { key: "keptDeviceIdleDays", label: "Kept devices: days unused before sign-out", channels: [] },
];
const SCOPABLE_KEYS = new Set(SCOPABLE.map((x) => x.key));
const ROLE_IDS: Role[] = ["secretary", "delivery"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseScopes(raw: unknown): Record<string, Scope> {
  let v: unknown = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return {};
    try {
      v = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, Scope> = {};
  for (const [k, sc] of Object.entries(v as Record<string, unknown>)) {
    if (!SCOPABLE_KEYS.has(k) || !sc || typeof sc !== "object") continue;
    const x = sc as Record<string, unknown>;
    const s: Scope = {};
    if (typeof x.from === "string" && DATE.test(x.from)) s.from = x.from;
    if (typeof x.to === "string" && DATE.test(x.to)) s.to = x.to;
    if (Array.isArray(x.channels)) s.channels = x.channels.filter((c): c is Channel => CHANNELS.some((C) => C.id === c));
    if (x.notOnRest === true) s.notOnRest = true;
    if (Array.isArray(x.roles)) s.roles = x.roles.filter((r): r is Role => ROLE_IDS.includes(r as Role));
    out[k] = s;
  }
  return out;
}

/** Refuses a scope list that would not work (for All Settings). */
export function checkScopes(raw: string): string | null {
  if (!raw.trim()) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return "The scopes could not be read.";
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return "The scopes could not be read.";
  for (const [k, sc] of Object.entries(v as Record<string, Scope>)) {
    if (!SCOPABLE_KEYS.has(k)) return `${k} does not take a scope.`;
    if (sc.from && !DATE.test(sc.from)) return `${k}: the start date is not a date.`;
    if (sc.to && !DATE.test(sc.to)) return `${k}: the end date is not a date.`;
    if (sc.from && sc.to && sc.from > sc.to) return `${k}: the end date is before the start date.`;
  }
  return null;
}

const easternDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/** Does the scope let the chosen value work now, on this channel? */
export function scopeApplies(sc: Scope | undefined, ctx: { now?: Date; channel?: Channel; rest?: boolean } = {}): boolean {
  if (!sc) return true;
  const day = easternDay(ctx.now ?? new Date());
  if (sc.from && day < sc.from) return false;
  if (sc.to && day > sc.to) return false;
  if (sc.channels?.length && ctx.channel && !sc.channels.includes(ctx.channel)) return false;
  if (sc.notOnRest && ctx.rest) return false;
  return true;
}

/**
 * The value a switch has here and now: the chosen value inside its scope, today's value (the default) outside it.
 * `s` is the settings object (getSettings()); `ctx.rest` says whether it is Shabbos or Yom Tov now.
 */
export function scoped(s: Record<string, unknown>, key: string, ctx: { now?: Date; channel?: Channel; rest?: boolean } = {}): unknown {
  const sc = parseScopes(s.settingScopes)[key];
  return scopeApplies(sc, ctx) ? s[key] : (SETTING_DEFAULTS as Record<string, unknown>)[key];
}

/** The same, reading the settings and (only when a scope asks for it) Shabbos and Yom Tov from the texts' calendar. */
export async function scopedValue(key: string, ctx: { now?: Date; channel?: Channel } = {}): Promise<unknown> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  const sc = parseScopes(s.settingScopes)[key];
  let rest = false;
  if (sc?.notOnRest) {
    const { refreshSmsCalendar, restNow } = await import("@/lib/sms");
    await refreshSmsCalendar().catch(() => undefined);
    rest = restNow(ctx.now ?? new Date());
  }
  return scoped(s, key, { ...ctx, rest });
}

/** May this role change this switch? The Owner always; others only when the Owner ticked their role. */
export function mayChange(s: Record<string, unknown>, key: string, role: Role): boolean {
  if (role === "owner") return true;
  return Boolean(parseScopes(s.settingScopes)[key]?.roles?.includes(role));
}

/**
 * A switch's value here and now (Dec 3, 2026): Admin's option rules (All Settings > Option Rules, setting-options.ts)
 * are the one rules layer. Any older "where, when and who" saved in settingScopes is still honoured first, so nothing
 * changes on the day of the move; once settingScopes is empty on live, only the option rules apply.
 */
export async function settingHere(key: string, ctx: { now?: Date; channel?: Channel; role?: string | null } = {}): Promise<unknown> {
  const base = await scopedValue(key, ctx);
  if (typeof base !== "boolean" && typeof base !== "string" && typeof base !== "number") return base;
  const { effectiveValue } = await import("@/lib/setting-options");
  return effectiveValue(key, base, { channel: ctx.channel, role: ctx.role ?? null, at: ctx.now });
}

/** The switches the older list still holds a rule for (empty = it can be removed). Read-only, for System Status. */
export function oldScopesLeft(s: Record<string, unknown>): { key: string; label: string; scope: Scope }[] {
  const sc = parseScopes(s.settingScopes);
  return Object.entries(sc)
    .filter(([, v]) => Object.keys(v).length > 0)
    .map(([key, scope]) => ({ key, label: SCOPABLE.find((x) => x.key === key)?.label ?? key, scope }));
}
