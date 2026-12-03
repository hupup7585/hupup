/**
 * O-20 (deep check, Dec 2, 2026): switches that were set in the code are now Admin switches (Settings > Features, "Switches
 * that were in the code"). One setting, "codeSwitchOverrides" (JSON {id: value}); blank or a missing id = today's value
 * from the code. Turning ON one that texts customers, records callers, costs money or changes texting consent
 * (sensitive) needs the Owner's code and typed words, like the other sensitive switches. Turning anything OFF never does.
 *
 * The helpers that read these are plain (not async), so the last settings loaded on this server are remembered here
 * (getSettings calls rememberCodeSwitches, as it does for the business location): a change reaches every page and call
 * within the settings refresh (15 seconds), with no deploy. No imports here, so anything can use it.
 */
export type CodeSwitchDef = { id: string; label: string; today: boolean | string; modes?: readonly string[]; sensitive?: boolean; note?: string };

export const CODE_SWITCHES: readonly CodeSwitchDef[] = [
  { id: "sms_terms_v2", label: "SMS Terms v3 (JOIN, the promo confirmation texts) on the live site", today: true, sensitive: true },
  { id: "phone_promo", label: "Promo sign-up steps on the phone", today: "off", modes: ["off", "owner_test", "live"], sensitive: true },
  { id: "vm_call_out", label: "Calling a customer back from the voicemail menu (costs per call)", today: false, sensitive: true },
  { id: "vm_access", label: "Staff voicemail by phone", today: true },
  { id: "pay_dates", label: "After payment on the phone: the delivery and pickup dates line", today: true },
  { id: "speech_to_text", label: "Speech to text for spoken answers (costs after the free minutes)", today: true, sensitive: true },
  { id: "phone_receipt", label: "Receipt email after a phone payment", today: true },
  { id: "link_wording", label: "Payment link page rules wording", today: true },
  { id: "options_wording", label: "Payment link: nearest options list", today: true },
  { id: "late_email", label: "Late payment email", today: true },
  { id: "sms_catalog_reply", label: "Catalog reply to a CATALOG text", today: true },
  // Decided items (Dec 2, 2026): alternatives that cost money, Owner only, off
  { id: "twilio_scheduling", label: "Held texts scheduled at Twilio instead of our free timer (costs money)", today: false, sensitive: true },
  { id: "promo_second_number", label: "Promotions from a second Twilio number (promoSecondNumber; costs money)", today: false, sensitive: true },
] as const;
/** Already an Admin switch elsewhere, or locked (listed so the page explains where). */
export const CODE_SWITCHES_ELSEWHERE = [
  { id: "join_invite", where: "Campaigns: the JOIN invitation switch (joinInviteOn)" },
  { id: "website_catalog_form", where: "All Settings: siteCatalogCardOn" },
  { id: "new_email", where: "Locked on (approved Nov 10, 2026): info@ is in the HELP reply and the SMS Terms, set when the site is built. Switching the public email waits for Abraham." },
] as const;

export const CODE_SWITCHES_KEY = "codeSwitchOverrides";
const defOf = (id: string) => CODE_SWITCHES.find((d) => d.id === id);

export function validValue(d: CodeSwitchDef, v: unknown): boolean {
  return d.modes ? typeof v === "string" && d.modes.includes(v) : typeof v === "boolean";
}

export function parseOverrides(raw: unknown): Record<string, boolean | string> {
  const out: Record<string, boolean | string> = {};
  let o: unknown = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return out;
    try {
      o = JSON.parse(raw);
    } catch {
      return out;
    }
  }
  if (!o || typeof o !== "object" || Array.isArray(o)) return out;
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    const d = defOf(k);
    if (d && validValue(d, v)) out[k] = v as boolean | string;
  }
  return out;
}
export function checkOverrides(raw: string): string | null {
  if (!raw.trim()) return null;
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return "Not readable (JSON).";
  }
  if (!o || typeof o !== "object" || Array.isArray(o)) return "Not readable (JSON).";
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    const d = defOf(k);
    if (!d) return `Unknown switch: ${k}.`;
    if (!validValue(d, v)) return `${d.label}: ${d.modes ? `one of ${d.modes.join(", ")}` : "on or off"}.`;
  }
  return null;
}

let current: Record<string, boolean | string> = {};
export function rememberCodeSwitches(settings: Record<string, unknown>) {
  current = parseOverrides(settings[CODE_SWITCHES_KEY]);
}
/** The switch's value now: the Owner's choice when set, else today's value from the code. */
export function codeSwitch(id: string, today: boolean): boolean;
export function codeSwitch<T extends string>(id: string, today: T): T;
export function codeSwitch(id: string, today: boolean | string): boolean | string {
  return Object.hasOwn(current, id) ? current[id] : today;
}
/** Is this change turning a sensitive switch on (from what is in effect now)? */
export function turnsOnSensitive(id: string, next: boolean | string, now: boolean | string): boolean {
  const d = defOf(id);
  if (!d?.sensitive) return false;
  const isOn = (v: boolean | string) => (typeof v === "boolean" ? v : v !== "off");
  return isOn(next) && (!isOn(now) || (typeof next === "string" && next !== now && next === "live"));
}
