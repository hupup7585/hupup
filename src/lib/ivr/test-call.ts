/*
 * Phone idea #15, test call mode (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off). Already built: payment test
 * numbers (paymentTestNumbers, card payments only for listed callers) and the simulated calls in the test suite. New
 * here: calls from the Owner's test numbers walk every path but never place an order or charge: at checkout the held
 * items are released and the call says so; staff ringing can be skipped; the call is marked "test" so no missed-call
 * alert, missed-call text, cart-left text or call summary goes out, and the call stats leave it out.
 * Admin "phoneTestCallMode" ("off" = today, or "on"); "phoneTestCallNumbers" (one a line); "phoneTestCallRing"
 * ("ring" staff as usual, or "skip": a line says which line would ring, then the main menu); "phoneTestCallAnnounce"
 * ("off", or "start": a line at the start says it is a test call). These lines play only to the Owner's test numbers.
 */
import { toE164 } from "@/lib/phone";

export const TEST_CALL_LINES = ["test_call_start", "test_call_no_order", "test_call_ring"] as const;

export function testNumbers(s: Record<string, unknown>): string[] {
  return String(s.phoneTestCallNumbers ?? "").split(/[\n,;]+/).map((x) => toE164(x.trim())).filter((x): x is string => Boolean(x));
}
export function isTestCall(s: Record<string, unknown>, from: string | null | undefined): boolean {
  if (String(s.phoneTestCallMode ?? "off") !== "on") return false;
  const f = toE164(from ?? "");
  return Boolean(f && testNumbers(s).includes(f));
}
export const testRingSkip = (s: Record<string, unknown>) => String(s.phoneTestCallRing ?? "ring") === "skip";
export const testAnnounce = (s: Record<string, unknown>) => String(s.phoneTestCallAnnounce ?? "off") === "start";
