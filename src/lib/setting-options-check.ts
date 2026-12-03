import { randomUUID } from "node:crypto";
import { configDef, configDefs, validateConfig, type ConfigDef } from "@/lib/config-registry";
import { ALWAYS_OWNER_KEYS, parseChangeRoles, delegable, type ChangeRoles } from "@/lib/setting-change-roles";
import { SENSITIVE_SWITCHES } from "@/lib/switch-guard";
import { CHANNELS, SHABBOS_CHOICES, parseOptionRules, type Channel, type OptionRule, type ShabbosChoice } from "@/lib/setting-options";

/**
 * Checks for the option rules and the who-may-change list (deep check addendum). A rule may be made for any setting the
 * Owner can change on All Settings, except customer and phone words (they keep their approval steps) and these two
 * lists themselves. Its value passes the setting's own check, exactly as a draft on All Settings does.
 */
/** Switches that cost money or record callers: only on their own page, with the fresh code (never by a rule). */
export const NO_RULE_KEYS = new Set([...Object.keys(SENSITIVE_SWITCHES), "phoneCardProvider", "stripeProvider"]);

export function ruleEligible(def: ConfigDef | null): def is ConfigDef {
  if (!def || def.wording || ALWAYS_OWNER_KEYS.has(def.key) || NO_RULE_KEYS.has(def.key) || def.key.startsWith("words.")) return false;
  if (def.mode === "edit") return true;
  // a switch or a selector edited on its own page (deep check addendum 3): its value is simple to check here too
  return def.mode === "page" && (def.type === "bool" || (def.type === "choice" && Boolean(def.choices?.length)));
}

/** Why a setting cannot have rules, in plain words (shown on its options screen). */
export function whyNoRules(def: ConfigDef): string {
  if (def.wording || def.key.startsWith("words.")) return "Customer and phone words keep their own approval steps, so they have no rules.";
  if (NO_RULE_KEYS.has(def.key)) return "This switch costs money or records callers: it is changed only on its own page, with the code sent to the Owner's phone.";
  if (ALWAYS_OWNER_KEYS.has(def.key)) return "This is part of the rules themselves.";
  if (def.mode === "locked") return `Locked: ${def.locked ?? "it cannot be changed here."}`;
  return "This value is checked on its own page, so rules for it are made there.";
}

/** The value checked like All Settings does (a switch or selector from its own page is checked here as well). */
export function checkValue(def: ConfigDef, raw: string): { ok: true; value: unknown } | { ok: false; error: string } {
  if (def.mode === "edit") return validateConfig(def, raw);
  const t = raw.trim();
  if (def.type === "bool") return ["on", "off", "true", "false"].includes(t) ? { ok: true, value: t === "on" || t === "true" } : { ok: false, error: "Choose on or off." };
  if (def.type === "choice" && def.choices?.includes(t)) return { ok: true, value: t };
  return { ok: false, error: `Choose one of: ${(def.choices ?? []).join(", ")}.` };
}
export const eligibleDefs = () => configDefs().filter(ruleEligible);

/** "11001, 11002" (order numbers as customers see them) or "12, 15" (customer, item or category numbers). */
export function numberList(raw: string, offset = 0): number[] | undefined | "bad" {
  const parts = raw.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
  if (!parts.length) return undefined;
  const out: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,9}$/.test(p)) return "bad";
    const n = Number(p) - offset;
    if (n <= 0) return "bad";
    out.push(n);
  }
  return [...new Set(out)];
}

export type RuleInput = {
  key: string;
  value: string;
  on: boolean;
  channels: string[];
  categoryIds: string[];
  productIds: string[];
  customers: string;
  orders: string;
  from: string;
  to: string;
  weekdays: string[];
  shabbos: string;
  note: string;
};

const WHEN = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;

/** A new rule from the form, or the plain-English reason it cannot be saved. */
export function buildRule(i: RuleInput): { ok: true; rule: OptionRule } | { ok: false; error: string } {
  const def = configDef(i.key);
  if (!ruleEligible(def)) return { ok: false, error: "Choose a setting from the list (customer and phone words keep their own approval steps)." };
  const v = checkValue(def, i.value);
  if (!v.ok) return { ok: false, error: `The value: ${v.error}` };
  const from = i.from.trim().slice(0, 16);
  const to = i.to.trim().slice(0, 16);
  if (from && !WHEN.test(from)) return { ok: false, error: "The start must be a date, or a date and time." };
  if (to && !WHEN.test(to)) return { ok: false, error: "The end must be a date, or a date and time." };
  if (from && to && (to.length === 10 ? `${to}T23:59` : to) < (from.length === 10 ? `${from}T00:00` : from)) return { ok: false, error: "The end is before the start." };
  const customers = numberList(i.customers);
  const orders = numberList(i.orders, 1000);
  if (customers === "bad") return { ok: false, error: "Customer numbers: whole numbers with commas between them." };
  if (orders === "bad") return { ok: false, error: "Order numbers: the numbers as shown on the order (like 11001), with commas between them." };
  const intList = (a: string[]) => {
    const n = [...new Set(a.map(Number).filter((x) => Number.isInteger(x) && x > 0))];
    return n.length ? n : undefined;
  };
  const channels = i.channels.filter((c) => (CHANNELS as readonly string[]).includes(c)) as Channel[];
  const weekdays = [...new Set(i.weekdays.map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))];
  const shabbos = ((SHABBOS_CHOICES as readonly string[]).includes(i.shabbos) ? i.shabbos : "any") as ShabbosChoice;
  const note = i.note.trim().slice(0, 200);
  if (/[<>]/.test(note)) return { ok: false, error: "The note: plain words, without < or >." };
  const rule: OptionRule = {
    id: randomUUID(),
    key: def.key,
    value: typeof def.default === "boolean" ? v.value === true : String(v.value),
    on: i.on,
    channels: channels.length ? channels : undefined,
    categoryIds: intList(i.categoryIds),
    productIds: intList(i.productIds),
    customerIds: customers,
    orderIds: orders,
    from: from || undefined,
    to: to || undefined,
    weekdays: weekdays.length && weekdays.length < 7 ? weekdays : undefined,
    shabbos,
    note: note || undefined,
  };
  return { ok: true, rule };
}

/** The whole saved list checked again (used before saving any change to it). */
export function checkRuleList(raw: string): string | null {
  const list = parseOptionRules(raw);
  if (list.length > 300) return "Up to 300 rules.";
  for (const r of list) if (!ruleEligible(configDef(r.key))) return `A rule names a setting that cannot have rules (${r.key}).`;
  return null;
}

/** The who-may-change list checked (only settings that can ever be handed over). */
export function checkChangeRoles(raw: string): string | null {
  const map: ChangeRoles = parseChangeRoles(raw);
  for (const k of Object.keys(map)) if (!delegable(configDef(k))) return `This setting stays the Owner's alone: ${k}.`;
  return null;
}
