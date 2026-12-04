/*
 * Phone idea #9, VIP caller list (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off): listed numbers skip the main
 * menu and ring a staff line straight away. The list uses the Blocked callers format (one number or pattern per line,
 * "| note" after it). Admin "phoneVipAction": "off" (today), "ring" (no greeting) or "greeting_ring" (the greeting,
 * then ring); Admin "phoneVipLine": the ring key (0, 2, 4, 5, 6 or 8; customer service 4 to start); Admin
 * "phoneVipWhenClosed": "menu" (that line is closed: the usual main menu) or "ring" (ring anyway; the ring step's own
 * closed rules, such as its voicemail). Never on Shabbos or Yom Tov: the closed greeting comes first, as for everyone.
 * No new words.
 */
import { matchBlock, parseBlockList, type BlockRule } from "./caller-filter";
import { lineOpen, loadHours, RING_KEY_LINE } from "@/lib/hours-schedule";

export const VIP_LINES = ["0", "2", "4", "5", "6", "8"] as const;

export type VipRoute = { k: string; greet: boolean; rule: BlockRule };

export function vipRoute(from: string | null | undefined, s: Record<string, unknown>, at: Date = new Date()): VipRoute | null {
  const action = String(s.phoneVipAction ?? "off");
  if (action !== "ring" && action !== "greeting_ring") return null;
  const rule = matchBlock(from, parseBlockList(String(s.phoneVipCallers ?? "")).filter((r) => r.pattern !== "withheld"));
  if (!rule) return null;
  const k = (VIP_LINES as readonly string[]).includes(String(s.phoneVipLine ?? "4")) ? String(s.phoneVipLine ?? "4") : "4";
  if (String(s.phoneVipWhenClosed ?? "menu") !== "ring") {
    const line = RING_KEY_LINE[k];
    if (!line || !lineOpen(loadHours(s as never), line, at, s as never)) return null;
  }
  return { k, greet: action === "greeting_ring", rule };
}
