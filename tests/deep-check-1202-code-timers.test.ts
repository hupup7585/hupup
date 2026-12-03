import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import twilio from "twilio";
import { PHONE_TIMERS, timerValues } from "@/lib/ivr/timers";
import { phonePayDialTwiml, phonePayDirectDial } from "@/lib/sola-phonepay";
import { watchDecision, WATCH_STOP_MS } from "@/lib/phonepay-watch";
import { QUOTE_DEADLINE_MS } from "@/lib/ivr/flow";

/* Deep check Dec 2, 2026, item 25: waits that were fixed in code are Phone settings > Timing, each starting at the
   value the code used, read at call time, and a value out of range falls back to that default. */
const NEW = { timerAddressLookup: 8, timerPhonePayDialRing: 30, timerPhonePayMaxCall: 900, timerPhonePayWatchStop: 16, timerStripeKeypad: 10, timerStripeKeypadAgain: 8 };

describe("deep check Dec 2 item 25: timers that were in code", () => {
  it("each is a Phone timing setting with today's value as its default", () => {
    for (const [k, v] of Object.entries(NEW)) expect(PHONE_TIMERS.find((t) => t.key === k)?.default, k).toBe(v);
    expect(QUOTE_DEADLINE_MS).toBe(NEW.timerAddressLookup * 1000);
    expect(WATCH_STOP_MS).toBe(NEW.timerPhonePayWatchStop * 60_000);
  });
  it("out of range falls back to the default", () => {
    expect(timerValues({ timerPhonePayDialRing: 500, timerAddressLookup: 0 })).toMatchObject({ timerPhonePayDialRing: 30, timerAddressLookup: 8 });
    expect(timerValues({ timerPhonePayDialRing: 45 }).timerPhonePayDialRing).toBe(45);
  });
  it("the Sola dial uses the ring time and longest call it is given (today's without)", () => {
    const a = new twilio.twiml.VoiceResponse();
    phonePayDirectDial(a as never, { number: "+18005550100", digits: "1#", action: "/x" });
    expect(a.toString()).toMatch(/timeout="30" timeLimit="900"/);
    const b = new twilio.twiml.VoiceResponse();
    phonePayDirectDial(b as never, { number: "+18005550100", digits: "1#", action: "/x", ringSeconds: 45, maxSeconds: 600 });
    expect(b.toString()).toMatch(/timeout="45" timeLimit="600"/);
    const c = new twilio.twiml.VoiceResponse();
    phonePayDialTwiml(c as never, "+18005550100", "1#", null, { ringSeconds: 20 });
    expect(c.toString()).toMatch(/timeout="20" timeLimit="900"/);
  });
  it("the payment check stops at the minutes it is given", () => {
    const started = new Date("2026-12-03T10:00:00Z");
    const a = { startedAt: started, amountCents: 1000, bridgedAt: null } as never;
    const at = (m: number) => new Date(started.getTime() + m * 60_000);
    expect(watchDecision(a, [], at(10), new Set(), false, 60 * 60_000)).toBe("wait");
    expect(watchDecision(a, [], at(16), new Set(), false, 60 * 60_000)).toBe("stop");
    expect(watchDecision(a, [], at(10), new Set(), false, 60 * 60_000, 10 * 60_000)).toBe("stop");
  });
  it("every place reads them at call time", () => {
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(flow).toContain("timerValues(settings as Record<string, unknown>).timerAddressLookup * 1000");
    expect(flow.match(/phonePayDirectDial\(vr, \{ \.\.\.payDialTimes\(s\),/g)).toHaveLength(3);
    expect(flow).toContain("baseUrl: config.baseUrl(), ...payDialTimes(s) };");
    const stripe = readFileSync("src/lib/stripe-pay-voice.ts", "utf8");
    expect(stripe).toContain("timeout: (await keypadTimes()).timerStripeKeypad");
    expect(stripe.match(/\(await keypadTimes\(\)\)\.timerStripeKeypadAgain/g)).toHaveLength(2);
    expect(stripe.match(/await dialTimes\(\)\)/g)).toHaveLength(2);
    expect(readFileSync("src/lib/phonepay-watch.ts", "utf8")).toContain("silenceMs, stopMs); // HS1");
  });
});
