/**
 * MN-08 (owner options, Dec 3, 2026): which voice each part of a call is in (setting voiceSwitchMode).
 *
 * Today ("puck_until_all", the starting value), checked in src/lib/ivr/flow.ts (spLine, sayLive) and prompts.ts:
 *  - a fixed line with a recording on the line plays that recording (Hark's recordings);
 *  - a fixed line with no recording is read by the computer voice (the hotline voice, Puck unless changed);
 *  - a changing part (a name, a price, a date) plays Hark's word recordings when every word has one, else the paid
 *    Google Achird voice when its switch is on (locked, off), else the computer voice (Puck).
 *  The "Whole lines from recorded pieces" switch (achirdWholeLine) no longer changes what plays (Nov 22, 2026).
 *
 * "achird_fixed_puck_live": fixed lines and fixed pieces play their recordings (Achird); every changing part is said
 * by the computer voice (Puck), never from word recordings and never by the paid Google voice.
 * "achird_everywhere": recordings everywhere, and every part with no recording in Achird. Twilio cannot speak Achird
 * (it dropped calls, Nov 15, 2026), so that needs the paid Google voice. This setting never turns it on: Admin refuses
 * achird_everywhere unless the Google voice switch is already on (its own lock and fresh code), and if the switch is
 * off the phone plays as today.
 */
export const VOICE_MODES = ["puck_until_all", "achird_fixed_puck_live", "achird_everywhere"] as const;
export type VoiceMode = (typeof VOICE_MODES)[number];
export const voiceModeOf = (v: unknown): VoiceMode => ((VOICE_MODES as readonly string[]).includes(String(v)) ? (v as VoiceMode) : "puck_until_all");

/** The answer that actually plays: achird_everywhere without the paid Google voice on is today's. */
export function effectiveVoiceMode(mode: VoiceMode, _googleLive: boolean): VoiceMode {
  // P24 (Abraham, Dec 3, 2026, 9:50 PM ET): the hotline voice is Puck forever; Achird is never used, so a saved
  // achird_everywhere plays as today whatever the paid Google voice is doing
  return mode === "achird_everywhere" ? "puck_until_all" : mode;
}

export type VoicePart = "fixed_recorded" | "fixed_unrecorded" | "live_recorded" | "live_unrecorded";
export type VoiceSource = "recording" | "computer_voice" | "google_achird";
/** The voice a part plays in under this answer (googleLive: the paid Google voice switch is on and its key is there). */
export function voiceForPart(part: VoicePart, mode0: VoiceMode, googleLive: boolean): VoiceSource {
  const mode = effectiveVoiceMode(mode0, googleLive);
  if (part === "fixed_recorded") return "recording";
  if (part === "fixed_unrecorded") return mode === "achird_everywhere" ? "google_achird" : "computer_voice";
  if (mode === "achird_fixed_puck_live") return "computer_voice";
  if (part === "live_recorded") return "recording";
  return googleLive ? "google_achird" : "computer_voice";
}

export const ACHIRD_EVERYWHERE_REFUSAL =
  "Achird cannot be turned on: it is not used (Abraham, Dec 3). The hotline voice is Puck. Nothing changed.";
/** The refusal for publishing this answer, or null. */
export function voiceModeRefusal(value: unknown, _googleLiveOnNow: boolean): string | null {
  return value === "achird_everywhere" ? ACHIRD_EVERYWHERE_REFUSAL : null; // P24: never, even with the paid voice on
}
