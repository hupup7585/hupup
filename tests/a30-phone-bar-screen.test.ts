import { describe, expect, it } from "vitest";

/* A30 (Complete Rental System checklist p.24): the phone bar screen, built around the one open question (the free
   @twilio/voice-sdk package). Off (softphoneOn). No device until Abraham says yes: Call stays disabled with a reason,
   Check Setup still works. Staff words only. */
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { NO_DEVICE, barStep, callBlocked, callClock, pressKey, type BarState, type SoftphoneDevice } from "@/lib/softphone-bar";

const fake = async (): Promise<SoftphoneDevice> => ({ connect: async () => ({ mute() {}, sendDigits() {}, disconnect() {}, onEnd() {} }), destroy() {} });

describe("A30: phone bar screen", () => {
  it("Off to start, and no phone library until the open question is answered", () => {
    expect(SETTING_DEFAULTS.softphoneOn).toBe(false);
    expect(NO_DEVICE).toBeNull();
    expect(callBlocked({ s: "ready" }, "845-555-0101", NO_DEVICE)).toMatch(/@twilio\/voice-sdk/);
    const pkg = JSON.parse(readFileSync("package.json", "utf8"));
    expect({ ...pkg.dependencies, ...pkg.devDependencies }["@twilio/voice-sdk"]).toBeUndefined();
  });

  it("the states: check, ready, call, answer, mute, hang up; bad setup shows the reason", () => {
    let st: BarState = { s: "idle" };
    st = barStep(st, { t: "dial", to: "+18455550101" });
    expect(st).toEqual({ s: "idle" }); // no call before setup is checked
    st = barStep(barStep(st, { t: "check" }), { t: "token_bad", note: "The phone bar is off." });
    expect(st).toEqual({ s: "error", note: "The phone bar is off." });
    st = barStep(barStep(st, { t: "check" }), { t: "token_ok" });
    expect(st).toEqual({ s: "ready" });
    st = barStep(barStep(st, { t: "dial", to: "+18455550101" }), { t: "answered", at: 1000 });
    expect(st).toEqual({ s: "in_call", to: "+18455550101", since: 1000, muted: false });
    expect(barStep(st, { t: "check" })).toBe(st); // no re-check during a call
    st = barStep(st, { t: "mute" });
    expect(st).toMatchObject({ muted: true });
    expect(barStep(st, { t: "ended" })).toEqual({ s: "ready" });
  });

  it("dial pad, Call button reasons and the call timer", () => {
    expect(pressKey("845", "5")).toBe("8455");
    expect(pressKey("845", "x")).toBe("845");
    expect(pressKey("1".repeat(20), "2")).toHaveLength(20);
    expect(callBlocked({ s: "idle" }, "8455550101", fake)).toMatch(/Check Setup/);
    expect(callBlocked({ s: "ready" }, "12", fake)).toMatch(/US phone number/);
    expect(callBlocked({ s: "ready" }, "(845) 555-0101", fake)).toBeNull();
    expect(callClock(7_400)).toBe("0:07");
    expect(callClock(750_000)).toBe("12:30");
    expect(callClock(-5)).toBe("0:00");
  });

  it("shown only with the switch on, the right person and the Twilio values set", () => {
    const page = readFileSync("src/app/admin/(app)/phone/live/page.tsx", "utf8");
    expect(page).toContain("mayClickToCall(st, me.role) && softphoneOn(st) ? softphoneEnvReady() ? <PhoneBar />");
    const bar = readFileSync("src/app/admin/(app)/phone/live/PhoneBar.tsx", "utf8");
    expect(bar).toContain('fetch("/api/admin/softphone-token", { method: "POST" })');
    expect(bar).not.toMatch(/uppercase/);
  });
});
