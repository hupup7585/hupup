/**
 * DEEP CHECK addendum (Abraham via Hark, Wed Dec 2, 2026, 10:45-10:46 PM ET): every DEEP CHECK switch and selector gets
 * every kind of option, built once here so Abraham only picks later:
 *  (1) On/Off and (2) every listed choice: the setting itself (All Settings), unchanged.
 *  (2) combinations and (3) custom values: a rule gives the setting its own value (any value the setting's own check
 *      accepts: a choice, an amount, a percent, a number of days or minutes, a time, words).
 *  (4) where: everywhere, or only for a channel (website, phone line, staff/Admin), categories, items, customers, orders.
 *  (5) when: always, or a date range (start and end), weekdays and a time window, and Shabbos/Yom Tov aware (only during
 *      Shabbos and Yom Tov, or never during them).
 *  (6) who may change it: today's rule (Owner), or chosen roles. Money-moving settings stay Owner only, whatever is set.
 * Rules are read top to bottom; the first rule whose conditions all match gives the value; no match = the setting's
 * own value. No rules (the default) = exactly today's behavior. Abraham's decided values stay the setting's own value;
 * rules only add switchable alternatives next to them.
 *
 * Stored in one setting (optionLayers), saved through the same draft, publish, approval and Undo steps as every other
 * setting. A rule value with customer words needs the Owner's approval of the exact text, as the setting itself.
 */
export const LAYER_SETTING = "optionLayers";
export const CHANNELS = ["website", "phone", "admin"] as const;
export type Channel = (typeof CHANNELS)[number];
export const EDIT_ROLES = ["owner", "secretary", "delivery"] as const;

/** The DEEP CHECK settings (W-01..W-16, WB-33..WB-54); tests keep this list complete against settings.ts. */
export const DEEP_CHECK_KEYS = [
  "webConsentMarketingWeb", "webConsentMarketingWebOn", "payLinkRealOpenOnly", "payLinkPreviewBots", "emailHoldRestOn", "emailHoldRestKinds",
  "invoiceLinkDays", "invoiceLinkExpiredOn", "invoiceLinkExpiredText", "siteSchemaDescription", "siteSchemaTown", "siteSchemaPriceRange",
  "siteSchemaProfileLinks", "siteSchemaMapPinOn", "sitePageItemPricesOn", "siteOnlineBooking", "siteItemPagesOn", "siteTownPagesOn",
  "siteItemPageSizeOn", "siteItemPageTitle", "siteItemPageDescription", "siteTownPageTitle", "siteTownPageDescription", "siteVisitsOn",
  "siteReviewsOn", "siteReviews", "siteReviewsTitle", "siteA11yExtrasOn", "helpReplyUsesSiteContact", "siteTextsPerDayMax",
  "paidCalendarOn", "paidReceiptPdfOn", "paidCalendarLabel", "paidReceiptPdfLabel",
  "signupCodeMode", "signupCodeOwnWords", "startReplyMode", "siteCatalogTextMode", "siteCatalogReplyAskText", "siteCatalogReplyAskedLine",
  "siteSectionBreaks", "siteLogoSkyHeader", "siteLogoSkyFooter", "siteLogoSkyTab", "siteAreaCardStyle", "adminExportExcelOn",
  "adminExportSheetsOn", "siteAreaLineMode", "siteAreaLineOwn", "websiteHoldMode", "websiteHoldMinutes", "guardPhraseStyle",
  "siteInvoiceTitleStyle", "siteUnsubscribeDescription", "sitePayDescription", "siteInvoiceDescription", "seasonalJoinConfirmScope",
  "siteFormDownLine", "siteFormDownLineOwn", "firstTextEndingMode", "receiptLastLine", "termsSwitchScope", "termsLivePayOn",
  "termsLiveBookingOn", "termsLivePhoneOn", "smsTermsLock", "siteLogoSource", "siteLogoUploaded", "payReviewPageMode",
  "siteGoogleFriday", "unprovenSignupMode", "unprovenAskText",
] as const;

/**
 * Addendum 3 (10:50 PM ET): the extra options apply to every setting in the system, not only the deep check ones: every
 * setting edited on All Settings, and every switch edited on its own page. Never: the switches that need a typed safety
 * phrase to turn on (a rule must not get around it), the protected Shabbos and Yom Tov closures (locked), and this list.
 */
export const NO_LAYER_KEYS = new Set<string>(["optionLayers", "sensitiveSwitchGuard", "callRecording", "googleLiveVoice", "solaPhonePayOn", "phoneCardProvider", "liveRefundsOn"]);
export const layerAllowed = (key: string, def: { mode: string; type: string } | null | undefined) =>
  Boolean(def) && !NO_LAYER_KEYS.has(key) && (def!.mode === "edit" || (def!.mode === "page" && def!.type === "bool"));

/** Money-moving or payment settings: rules and editors stay Owner only, whatever the roles list says. */
const MONEY_WORDS = /pay|price|deposit|refund|charge|discount|offer|promo|sola|stripe|card|fee|tax|amount|cost|invoice|hold|delivery(Extra|Promo)|hand|stacking|holiday|laser|catalogSend|cash/i;
export const isMoneyKey = (key: string) => MONEY_KEYS.has(key) || MONEY_WORDS.test(key);
export const MONEY_KEYS = new Set<string>(["siteOnlineBooking", "websiteHoldMode", "websiteHoldMinutes", "payReviewPageMode", "termsLivePayOn", "payLinkRealOpenOnly", "payLinkPreviewBots", "invoiceLinkDays", "sitePageItemPricesOn", "sitePriceDisplay"]);

export type LayerWhen = {
  channels?: Channel[];
  categories?: number[];
  items?: number[];
  customers?: number[];
  orders?: number[];
  /** YYYY-MM-DD, business time zone, both days included. */
  from?: string;
  to?: string;
  /** 0 = Sunday ... 6 = Shabbos. */
  days?: number[];
  /** HH:MM, business time zone; an end before the start runs past midnight. */
  start?: string;
  end?: string;
  /** only: only during Shabbos and Yom Tov (the website's closed window); never: never during them. */
  shabbos?: "only" | "never";
};
export type LayerRule = { when: LayerWhen; value: unknown; note?: string };
export type Layer = { rules?: LayerRule[]; editRoles?: string[] };
export type Layers = Record<string, Layer>;
export type LayerCtx = { channel?: Channel; categoryId?: number; itemId?: number; customerId?: number; orderId?: number };
export type LayerNow = { date: string; day: number; time: string; shabbos: boolean };

export function parseLayers(raw: unknown): Layers {
  if (!raw) return {};
  try {
    const v = typeof raw === "string" ? JSON.parse(raw) : raw;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Layers) : {};
  } catch {
    return {};
  }
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const ids = (v: unknown) => Array.isArray(v) && v.length > 0 && v.every((n) => Number.isInteger(n) && n > 0);

/** Checks the whole layer setting; each rule's value must pass the setting's own check (defOf gives it). */
export function checkLayers(raw: string, checkValue: (key: string, value: unknown) => string | null, allowedKey: (key: string) => boolean = (k) => (DEEP_CHECK_KEYS as readonly string[]).includes(k)): string | null {
  if (!String(raw ?? "").trim()) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return "The options are not readable. Use the Options page.";
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return "The options are not readable. Use the Options page.";
  for (const [key, layer] of Object.entries(v as Layers)) {
    if (!allowedKey(key)) return `${key} has no extra options.`;
    if (!layer || typeof layer !== "object") return `${key}: the options are not readable.`;
    if (layer.editRoles !== undefined) {
      if (!Array.isArray(layer.editRoles) || !layer.editRoles.every((r) => (EDIT_ROLES as readonly string[]).includes(r))) return `${key}: choose roles from owner, secretary, delivery.`;
      if (isMoneyKey(key) && layer.editRoles.some((r) => r !== "owner")) return `${key} moves money or payments, so only the Owner may change it.`;
    }
    const rules = layer.rules ?? [];
    if (!Array.isArray(rules) || rules.length > 50) return `${key}: up to 50 rules.`;
    for (const [i, r] of rules.entries()) {
      const at = `${key}, rule ${i + 1}`;
      const w = (r?.when ?? {}) as LayerWhen;
      if (typeof w !== "object") return `${at}: the conditions are not readable.`;
      if (w.channels !== undefined && (!Array.isArray(w.channels) || !w.channels.length || !w.channels.every((c) => (CHANNELS as readonly string[]).includes(c)))) return `${at}: choose channels from website, phone, admin.`;
      for (const k of ["categories", "items", "customers", "orders"] as const) if (w[k] !== undefined && !ids(w[k])) return `${at}: ${k} must be a list of numbers.`;
      for (const k of ["from", "to"] as const) if (w[k] !== undefined && !(ISO.test(String(w[k])) && !Number.isNaN(Date.parse(String(w[k]))))) return `${at}: dates are written 2026-12-24.`;
      if (w.from && w.to && w.from > w.to) return `${at}: the start date is after the end date.`;
      if (w.days !== undefined && (!Array.isArray(w.days) || !w.days.length || !w.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6))) return `${at}: days are 0 (Sunday) to 6 (Shabbos).`;
      for (const k of ["start", "end"] as const) if (w[k] !== undefined && !HM.test(String(w[k]))) return `${at}: times are written 18:30.`;
      if ((w.start === undefined) !== (w.end === undefined)) return `${at}: give both a start and an end time.`;
      if (w.shabbos !== undefined && w.shabbos !== "only" && w.shabbos !== "never") return `${at}: Shabbos is only or never.`;
      if (!("value" in (r ?? {}))) return `${at}: give the value.`;
      const bad = checkValue(key, r.value);
      if (bad) return `${at}: ${bad}`;
    }
  }
  return null;
}

/** Whether a rule's conditions all match. Conditions not given match everything. */
export function matches(w: LayerWhen, ctx: LayerCtx, now: LayerNow): boolean {
  if (w.channels && !(ctx.channel && w.channels.includes(ctx.channel))) return false;
  if (w.categories && !(ctx.categoryId && w.categories.includes(ctx.categoryId))) return false;
  if (w.items && !(ctx.itemId && w.items.includes(ctx.itemId))) return false;
  if (w.customers && !(ctx.customerId && w.customers.includes(ctx.customerId))) return false;
  if (w.orders && !(ctx.orderId && w.orders.includes(ctx.orderId))) return false;
  if (w.from && now.date < w.from) return false;
  if (w.to && now.date > w.to) return false;
  if (w.days && !w.days.includes(now.day)) return false;
  if (w.start && w.end) {
    const inside = w.start <= w.end ? now.time >= w.start && now.time < w.end : now.time >= w.start || now.time < w.end;
    if (!inside) return false;
  }
  if (w.shabbos === "only" && !now.shabbos) return false;
  if (w.shabbos === "never" && now.shabbos) return false;
  return true;
}

/** The value for one setting: the first matching rule's, else the setting's own. */
export function resolveValue(base: unknown, layer: Layer | undefined, ctx: LayerCtx, now: LayerNow): unknown {
  for (const r of layer?.rules ?? []) if (matches(r.when ?? {}, ctx, now)) return r.value;
  return base;
}

export const usesShabbos = (layers: Layers) => Object.values(layers).some((l) => (l.rules ?? []).some((r) => r.when?.shabbos));

/** The business-time-zone moment, for date, weekday and time rules. */
export function layerNow(at: Date, shabbos: boolean): LayerNow {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" }).formatToParts(at).map((x) => [x.type, x.value]));
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { date: `${p.year}-${p.month}-${p.day}`, day, time: `${p.hour}:${p.minute}`, shabbos };
}

/** Applies every layer to a settings object (a copy). */
export function applyLayers<T extends Record<string, unknown>>(s: T, layers: Layers, ctx: LayerCtx, now: LayerNow): T {
  const out = { ...s } as Record<string, unknown>;
  for (const [key, layer] of Object.entries(layers)) if (key in out && layer.rules?.length) out[key] = resolveValue(out[key], layer, ctx, now);
  return out as T;
}

/** Who may change this setting (and its options): the Owner always; other roles only when chosen (never for money). */
export function mayChange(key: string, role: string, layers: Layers): boolean {
  if (role === "owner") return true;
  if (isMoneyKey(key)) return false;
  return Boolean(layers[key]?.editRoles?.includes(role));
}

// ---- the request's context (channel, category, item, customer, order) -------------------------------------------
type Store = { run<R>(ctx: LayerCtx, fn: () => R): R; getStore(): LayerCtx | undefined };
const g = globalThis as unknown as { AsyncLocalStorage?: new () => Store; __hupLayerCtx?: Store };
const store = (): Store | null => (g.__hupLayerCtx ??= g.AsyncLocalStorage ? new g.AsyncLocalStorage() : undefined) ?? null;

/** Runs fn with this context: settings read inside it follow the rules for that channel, item, customer or order. */
export function withLayerCtx<R>(ctx: LayerCtx, fn: () => R): R {
  const s = store();
  if (!s) return fn();
  return s.run({ ...(s.getStore() ?? {}), ...ctx }, fn);
}
export const currentLayerCtx = (): LayerCtx => store()?.getStore() ?? {};
