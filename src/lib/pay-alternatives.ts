import type { Prefill } from "@/lib/pay-prefill";
import { UNIFORM_PAYMENT_HOLD_MINUTES, uniformPaymentHoldOn } from "@/lib/uniform-payment-hold";

/**
 * Payments items Y23 to Y38 (Abraham's decided list, Dec 3, 2026): the alternatives Abraham named, each an Admin option
 * that starts at today's behavior. Pure helpers only (no database), so the settings list and the tests can use them.
 * With every option at its default, each helper gives back exactly what the code did before.
 */
type S = Record<string, unknown>;

/** Y23: the website payment link hold in minutes, or null (blank = as today: the phone hold for a website order). */
export function websiteLinkHold(s: S): number | null {
  if (uniformPaymentHoldOn(s)) return UNIFORM_PAYMENT_HOLD_MINUTES; // WF-21: every payment-step hold 10 minutes; Off = today
  const raw = String(s.websiteLinkHoldMinutes ?? "").trim();
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 2 && n <= 240 ? n : null;
}

/** Y23: the hold minutes for an order's link: a website order (no link kind of its own) uses the website hold when set. */
export function holdMinutesFor(o: { linkHoldKind?: string | null; channel?: string | null }, holdFor: { phone: number; admin: number; website?: number | null }, kind: "phone" | "admin"): number {
  if (o.channel === "WEB" && o.linkHoldKind !== "phone" && o.linkHoldKind !== "admin" && holdFor.website) return holdFor.website;
  return holdFor[kind];
}

export type ReopenRule = { nextMorning: boolean; minutes: number | null };

/** Y26: "Pesach = nextMorning" / "Shavuot = 180", one per line (or separated by semicolons). Bad lines are skipped. */
export function parseHolidayOverrides(text: unknown): { name: string; rule: ReopenRule }[] {
  const out: { name: string; rule: ReopenRule }[] = [];
  for (const line of String(text ?? "").split(/[\n;]+/)) {
    const m = line.match(/^\s*([^=]+?)\s*=\s*(\S+)\s*$/);
    if (!m) continue;
    const v = m[2].trim();
    if (/^next\s*morning$/i.test(v) || v === "nextMorning") out.push({ name: m[1], rule: { nextMorning: true, minutes: null } });
    else if (/^\d+$/.test(v) && Number(v) >= 15 && Number(v) <= 240) out.push({ name: m[1], rule: { nextMorning: false, minutes: Number(v) } });
  }
  return out;
}

export function holidayOverridesRule(v: string): string | null {
  const lines = v.split(/[\n;]+/).filter((l) => l.trim());
  if (lines.length > 30) return "Keep it to 30 lines or fewer.";
  for (const l of lines) if (!parseHolidayOverrides(l).length) return `"${l.trim()}" is not a holiday name = minutes (15 to 240) or nextMorning.`;
  return null;
}

const norm = (x: string) => x.toLowerCase().replace(/shabbos/g, "shabbes").replace(/[^a-z0-9]+/g, " ").trim();

/** Y26 folded into Main's payLinkReopenRule (Dec 3, 2026): one switch; anything but "q21" (today) is the next morning. */
export const reopenNextMorning = (s: S) => String(s.payLinkReopenRule ?? "q21") === "next_working_day";

/**
 * Y26: the reopen rule for a closure whose closed days carry these calendar names. payLinkReopenRule "q21" (the default,
 * today) gives { nextMorning: false, minutes: null }: the Admin window, and the per-holiday lines are not used (the phone's
 * approved closing line says two hours after Shabbes). With "next_working_day" (refused at publish until the phone's line
 * for it is approved), the next business morning, and a per-holiday line can set its own minutes or the morning.
 */
export function reopenRuleFor(s: S, names: string[]): ReopenRule {
  const base: ReopenRule = { nextMorning: reopenNextMorning(s), minutes: null };
  if (!base.nextMorning) return base;
  const list = parseHolidayOverrides(s.payReopenHolidayOverrides);
  if (!list.length) return base;
  const have = names.map(norm);
  // the last matching line wins, so a later line can correct an earlier one
  let hit: ReopenRule | null = null;
  for (const o of list) if (have.some((n) => n.includes(norm(o.name)))) hit = o.rule;
  return hit ?? base;
}

/** Y26: the longest window any closure may use (the lookback for a window that just ended); today's window by default. */
export function longestWindowMinutes(s: S, windowMinutes: number): number {
  if (!reopenNextMorning(s)) return windowMinutes;
  return Math.max(windowMinutes, ...parseHolidayOverrides(s.payReopenHolidayOverrides).map((o) => o.rule.minutes ?? 0));
}

/** Y28: payAfter (today) or cancel. */
export function refusedShabbesMode(s: S): "payAfter" | "cancel" {
  return s.payRefusedShabbesOrder === "cancel" ? "cancel" : "payAfter";
}

/** Y29: the draft words without the order number, each only when the switch is On and the words are filled in. */
export function noNumberDrafts(s: S): { text: string | null; subject: string | null } {
  if (s.payLinkNumberAfterPayment !== true) return { text: null, subject: null };
  const t = String(s.payLinkNoNumberTextDraft ?? "").trim();
  const sub = String(s.payLinkNoNumberSubjectDraft ?? "").trim();
  return { text: t && !t.includes("{number}") && t.includes("{link}") ? t : null, subject: sub && !sub.includes("{number}") ? sub : null };
}

/** Fill {name} parts (unknown parts stay as written). */
export function fillParts(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

/** Y30: star in the payment link menu goes to the main menu (Off = today, the card payment offer). */
export function starToMainMenu(s: S): boolean {
  return s.payLinkStarMainMenu === true;
}

const PREFILL_FIELDS = ["name", "firstName", "lastName", "email", "phone", "street", "city", "state", "zip", "description"] as const;
const PREFILL_GROUPS: Record<string, readonly (keyof Prefill)[]> = { address: ["street", "city", "state", "zip"] };

function skipList(v: unknown): string[] {
  return String(v ?? "").split(/[,\n]+/).map((x) => x.trim()).filter(Boolean);
}

export function prefillSkipRule(v: string): string | null {
  const known = new Set<string>([...PREFILL_FIELDS.map((f) => f.toLowerCase()), ...Object.keys(PREFILL_GROUPS)]);
  for (const f of skipList(v)) if (!known.has(f.toLowerCase())) return `"${f}" is not a field. Use: ${[...PREFILL_FIELDS, "address"].join(", ")}.`;
  return null;
}

/** Y32: the payment link prefill with the Owner's chosen fields left blank (blank = everything, as today). */
export function trimPrefill(p: Prefill, s: S): Prefill {
  const skip = skipList(s.payLinkPrefillSkip).map((x) => x.toLowerCase());
  if (!skip.length) return p;
  const drop = new Set<string>();
  for (const f of skip) for (const k of PREFILL_GROUPS[f] ?? PREFILL_FIELDS.filter((x) => x.toLowerCase() === f)) drop.add(k);
  // a name left blank leaves its parts blank too (Sola shows the name from them)
  if (drop.has("name")) ["firstName", "lastName"].forEach((k) => drop.add(k));
  const out: Prefill = { ...p };
  for (const k of drop) delete (out as Record<string, unknown>)[k];
  return out;
}

/** Y33: the billing box on the payment link: unchecked (today), prechecked or hidden. */
export type BillingBox = "unchecked" | "prechecked" | "hidden";
export function billingBoxMode(s: S): BillingBox {
  const v = s.payLinkBillingBox;
  return v === "prechecked" || v === "hidden" ? v : "unchecked";
}

/** Y34: the waiting page words, or null (today's page): only with the switch On and the draft words filled in. */
export function paidPendingWords(s: S, order: string): string | null {
  if (s.paidPendingPage !== true) return null;
  const w = String(s.paidPendingWordsDraft ?? "").trim();
  return w ? fillParts(w, { order }) : null;
}

/** Y37: MONEY. Void a charge the backup hang-up check found on a released order that could not be booked again. Off by default. */
export function hangupAutoVoidOn(s: S): boolean {
  return s.hangupAutoVoid === true;
}
