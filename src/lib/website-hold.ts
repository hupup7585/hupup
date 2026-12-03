/**
 * WB-41 (deep check website, Dec 2, 2026): how long a website order would hold its items before payment, for when a
 * website checkout exists (W-07 phase 1 holds nothing). phone (today's default, as a link from the phone line: 10
 * minutes), admin (as Admin New booking: 25 minutes), own (websiteHoldMinutes), or continue (the phone line's minutes,
 * counted only from "Continue to Secure Payment", nothing held before).
 */
import { UNIFORM_PAYMENT_HOLD_MINUTES, uniformPaymentHoldOn } from "@/lib/uniform-payment-hold";

export const WEBSITE_HOLD_MODES = ["phone", "admin", "own", "continue"] as const;
export type WebsiteHoldMode = (typeof WEBSITE_HOLD_MODES)[number];

const minutes = (raw: unknown, fallback: number) => {
  const n = Math.floor(Number(raw));
  if (raw === null || raw === undefined || String(raw).trim() === "" || !Number.isFinite(n) || n > 240) return fallback;
  return Math.max(2, n);
};

export function websiteHold(s: Record<string, unknown>): { mode: WebsiteHoldMode; minutes: number; startsAt: "order" | "continue" } {
  const v = String(s.websiteHoldMode ?? "phone").trim().toLowerCase();
  const mode = ((WEBSITE_HOLD_MODES as readonly string[]).includes(v) ? v : "phone") as WebsiteHoldMode;
  const phone = minutes(s.phoneLinkHoldMinutes, 10);
  const m = mode === "admin" ? minutes(s.adminLinkHoldMinutes, 25) : mode === "own" ? minutes(s.websiteHoldMinutes, phone) : phone;
  if (uniformPaymentHoldOn(s)) return { mode, minutes: UNIFORM_PAYMENT_HOLD_MINUTES, startsAt: mode === "continue" ? "continue" : "order" }; // WF-21 (Off = today)
  return { mode, minutes: m, startsAt: mode === "continue" ? "continue" : "order" };
}
