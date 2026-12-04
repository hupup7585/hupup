/**
 * A30 (Complete Rental System checklist p.24): the phone bar's screen logic, kept free of any phone library so it is
 * built and tested now. The one open question (Abraham: add the free @twilio/voice-sdk package?) only decides which
 * "device" plugs in: until then there is none (NO_DEVICE), the Call button stays disabled with a plain reason, and
 * "Check Setup" still proves the switch, the access and the three Twilio values (getting a token is free).
 * Admin switch softphoneOn stays Off (calls cost money per minute). Staff words only; no customer words.
 */
import { usPhone } from "@/lib/phone";

/** One live call from the browser (what a phone library hands back). */
export type SoftphoneCall = { mute(on: boolean): void; sendDigits(d: string): void; disconnect(): void; onEnd(cb: () => void): void };
/** The browser phone itself. `null` = no phone library added yet (the open question). */
export type SoftphoneDevice = { connect(to: string): Promise<SoftphoneCall>; destroy(): void };
export type DeviceMaker = ((token: string) => Promise<SoftphoneDevice>) | null;

/** Until Abraham says yes to the package, there is no device; this one line is all that changes after a yes. */
export const NO_DEVICE: DeviceMaker = null;

export type BarState =
  | { s: "idle"; note?: string }
  | { s: "checking" }
  | { s: "ready" }
  | { s: "calling"; to: string }
  | { s: "in_call"; to: string; since: number; muted: boolean }
  | { s: "error"; note: string };

export type BarEvent =
  | { t: "check" }
  | { t: "token_ok" }
  | { t: "token_bad"; note: string }
  | { t: "dial"; to: string }
  | { t: "answered"; at: number }
  | { t: "mute" }
  | { t: "ended" }
  | { t: "failed"; note: string };

/** The phone bar's states. Unexpected events leave the state as it is. Pure. */
export function barStep(st: BarState, ev: BarEvent): BarState {
  switch (ev.t) {
    case "check":
      return st.s === "idle" || st.s === "error" || st.s === "ready" ? { s: "checking" } : st;
    case "token_ok":
      return st.s === "checking" ? { s: "ready" } : st;
    case "token_bad":
      return st.s === "checking" ? { s: "error", note: ev.note } : st;
    case "dial":
      return st.s === "ready" ? { s: "calling", to: ev.to } : st;
    case "answered":
      return st.s === "calling" ? { s: "in_call", to: st.to, since: ev.at, muted: false } : st;
    case "mute":
      return st.s === "in_call" ? { ...st, muted: !st.muted } : st;
    case "ended":
      return st.s === "calling" || st.s === "in_call" ? { s: "ready" } : st;
    case "failed":
      return { s: "error", note: ev.note };
  }
}

export const DIAL_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"] as const;

/** Adds a dial-pad key to the typed number (at most 20 characters; only digits, *, # and +). Pure. */
export const pressKey = (typed: string, key: string) => (/^[0-9*#+]$/.test(key) ? (typed + key).slice(0, 20) : typed);

/** Why the Call button is not usable right now, or null when it is. Pure. */
export function callBlocked(st: BarState, typed: string, device: DeviceMaker): string | null {
  if (!device) return "Calling from the browser waits for Abraham's yes on the free Twilio voice package (@twilio/voice-sdk). Use Call above meanwhile.";
  if (st.s !== "ready") return "Press Check Setup first.";
  if (!usPhone(typed)) return "Type a US phone number.";
  return null;
}

/** The call timer, like 0:07 or 12:30. Pure. */
export function callClock(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}
