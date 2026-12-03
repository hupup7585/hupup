import { codeSwitch } from "@/lib/code-switches";
import { PROMPTS, RETIRED_PROMPTS, promptWaiting, type PromptKey, type PromptOverrides } from "@/lib/ivr/prompts";
import { phonePromoMode } from "@/lib/phone-promo";
import { stripePhonePayMode } from "@/lib/phone-pay";
import { SMS_CATALOG_REPLY_ON, infoCatalogAutoreplyOn } from "@/lib/catalog-send";
import { termsActive } from "@/lib/rental-terms";

/** Live, Waiting for approval, Not active yet (with the reason), or Not used (an old line kept for the record). */
export type LineStatus = { status: "Live" | "Waiting for approval" | "Not active yet" | "Not used"; reason?: string };


/** Why a line can't play yet, even when its wording is fine (features that are switched off). */
export function notActiveReason(key: string, env: Record<string, string | undefined> = process.env): string | null {
  if (key.startsWith("promo_") || key === "consent_marketing_v2") return phonePromoMode() === "off" ? "Phone promo steps are off until SMS Terms v3 is live and you approve a test recording." : null;
  if (key.startsWith("pay_")) return stripePhonePayMode() !== "live" ? "Keypad payment plays only on your own test calls until you approve a real test." : null;
  if (key.startsWith("vma_")) return "Staff voicemail access by phone runs on preview only until you approve it and the call-back price.";
  if (key === "spoken_readback") return "Waits for your OK on speech to text and its price.";
  if (key === "recording_notice") return "Call recording is off.";
  if (key === "msg_catalog_text") return codeSwitch("sms_catalog_reply", SMS_CATALOG_REPLY_ON) ? null : "Texting CATALOG replies are switched off.";
  if (key === "catalog_email_info") return infoCatalogAutoreplyOn(env) ? null : "Plays once the info@ Catalog auto-reply is connected (Cloudflare Email Worker).";
  if (key === "terms_notice" || key === "msg_terms_link") return termsActive() ? null : "The Terms step is off on the live site until the final Terms are in.";
  if (key === "instr_balloons" || key === "instr_paddle") return "Waits for your script.";
  return null;
}

/** PH-09 (Dec 2, 2026): lines still waiting for words that the Owner may retire in Admin ("retiredSlots"). */
export const RETIRABLE_SLOTS = ["instr_balloons", "instr_paddle", "taken_day_before", "taken_day_after", "taken_day_after_only", "taken_nearest_before", "taken_nearest_after", "nearest_date", "fri_only", "street_keys_intro", "street_pick_item", "street_none", "address_not_found", "phonepay_third_decline", "phonepay_blocked", "instr_laser", "ask_directions", "phonepay_approved_join"] as const;

/** The Owner's retired lines (only from the list above); they never play and show as Not used. */
export function retiredSlots(s: Record<string, unknown>): Set<string> {
  const allowed = new Set<string>(RETIRABLE_SLOTS);
  return new Set(String(s.retiredSlots ?? "").split(/[\s,]+/).filter((k) => allowed.has(k) && k in PROMPTS));
}

export function lineStatus(key: PromptKey, overrides: PromptOverrides, retired: Set<string> = new Set()): LineStatus {
  if (RETIRED_PROMPTS.has(key)) return { status: "Not used", reason: "An old line no longer played anywhere (kept for the record)." };
  if (retired.has(key)) return { status: "Not used", reason: "Retired in All settings (Lines retired by the Owner); it never plays." };
  if (promptWaiting(overrides, key)) return { status: "Waiting for approval", reason: notActiveReason(key) ?? undefined };
  const reason = notActiveReason(key);
  if (reason) return { status: "Not active yet", reason };
  return { status: "Live" };
}

export const ALL_PROMPT_KEYS = Object.keys(PROMPTS) as PromptKey[];
