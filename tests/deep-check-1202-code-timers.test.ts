import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PHONE_TIMERS, timerValues } from "@/lib/ivr/timers";
import { QUOTE_DEADLINE_MS } from "@/lib/ivr/flow";

/* Deep check Dec 2, 2026, item 25: waits that were fixed in code are Phone settings > Timing, each starting at the
   value the code used, read at call time, and a value out of range falls back to that default. The card payment
   waits (the Sola line, the payment check, the Stripe keypad) are on Payments' own timing settings (live Dec 3). */
describe("deep check Dec 2 item 25: timers that were in code", () => {
  it("the address price lookup wait is a Phone timing setting with today's value as its default", () => {
    expect(PHONE_TIMERS.find((t) => t.key === "timerAddressLookup")?.default).toBe(8);
    expect(QUOTE_DEADLINE_MS).toBe(8000);
  });
  it("out of range falls back to the default", () => {
    expect(timerValues({ timerAddressLookup: 0 }).timerAddressLookup).toBe(8);
    expect(timerValues({ timerAddressLookup: 12 }).timerAddressLookup).toBe(12);
  });
  it("the phone reads it at call time; no second Admin setting for the payment waits", () => {
    expect(readFileSync("src/lib/ivr/flow.ts", "utf8")).toContain("timerValues(settings as Record<string, unknown>).timerAddressLookup * 1000");
    for (const k of ["timerPhonePayDialRing", "timerPhonePayMaxCall", "timerPhonePayWatchStop", "timerStripeKeypad", "timerStripeKeypadAgain"]) expect(PHONE_TIMERS.some((t) => t.key === k), k).toBe(false);
  });
});
