/**
 * M4 alternative (Owner options, Dec 3, 2026). The decision stays: the live voice is Puck, and Achird only after
 * everything is recorded. The Owner may pick a voice per slot (setting slotVoices, one JSON object of slot -> choice):
 *  - "default" (or no entry; the starting value for every slot): exactly today (voiceSwitchMode and the switches decide);
 *  - "puck": a line with no recording on it is read by the computer voice in Puck, whatever the hotline voice is;
 *  - "achird": a line with no recording on it is said in Achird by the paid Google voice. Only while that voice is
 *    already on (its own lock and fresh code); Admin refuses to save it otherwise, and if the voice is later switched
 *    off the line plays as today. This setting never turns the paid voice on.
 * A line with a recording on it always plays the recording.
 */
import { PROMPTS } from "@/lib/ivr/prompts";

export const SLOT_VOICE_CHOICES = ["default", "puck", "achird"] as const;
export type SlotVoiceChoice = (typeof SLOT_VOICE_CHOICES)[number];
export const PUCK_VOICE = "Google.en-US-Chirp3-HD-Puck";

export const SLOT_ACHIRD_REFUSAL =
  "Achird for a slot cannot be saved: the phone company cannot speak Achird, so it needs the paid Google voice, which is off (it costs money and is switched only on Hotline prompts, slots page). Nothing changed.";

/** The saved choices (only puck and achird are kept; anything else is the default). Never throws. */
export function parseSlotVoices(raw: unknown): Record<string, "puck" | "achird"> {
  let v: unknown = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return {};
    try {
      v = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, "puck" | "achird"> = {};
  for (const [k, c] of Object.entries(v as Record<string, unknown>)) if (c === "puck" || c === "achird") out[k] = c;
  return out;
}

/** The check for a typed value (All settings): blank, or a JSON object of known slot names to default, puck or achird. */
export function checkSlotVoices(raw: string): string | null {
  if (!raw.trim()) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return "Write the voices as a list in braces, for example {\"main_menu\": \"puck\"}, or leave it empty for today's voices.";
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return "Write the voices as a list in braces, for example {\"main_menu\": \"puck\"}.";
  for (const [k, c] of Object.entries(v as Record<string, unknown>)) {
    if (!(k in PROMPTS)) return `"${k}" is not a recording slot name from Hotline prompts.`;
    if (!(SLOT_VOICE_CHOICES as readonly string[]).includes(String(c))) return `"${k}": choose default, puck or achird.`;
  }
  return null;
}

/** The refusal for saving these choices, or null. */
export function slotVoicesRefusal(raw: unknown, googleLiveOnNow: boolean): string | null {
  return !googleLiveOnNow && Object.values(parseSlotVoices(raw)).includes("achird") ? SLOT_ACHIRD_REFUSAL : null;
}

/** The voice that actually plays for a slot's unrecorded line: null = today's (default, or achird with the paid voice off). */
export function slotVoiceNow(choice: string | undefined, googleLive: boolean): "puck" | "achird" | null {
  if (choice === "puck") return "puck";
  if (choice === "achird" && googleLive) return "achird";
  return null;
}

/** Set one slot's choice (default removes it). Owner only (checked by the caller). Refused like the All settings save. */
export async function setSlotVoice(key: string, choice: string, userId: number | null): Promise<{ ok: boolean; message: string }> {
  if (!(key in PROMPTS)) return { ok: false, message: "That slot was not found." };
  if (!(SLOT_VOICE_CHOICES as readonly string[]).includes(choice)) return { ok: false, message: "Choose Default, Puck or Achird." };
  const { getSettings, saveSetting } = await import("@/lib/settings");
  const s = await getSettings();
  const next = parseSlotVoices(s.slotVoices);
  if (choice === "default") delete next[key];
  else next[key] = choice as "puck" | "achird";
  const googleOn = s.googleLiveVoice === true && Boolean(process.env.GOOGLE_TTS_API_KEY);
  const refusal = slotVoicesRefusal(next, googleOn);
  if (refusal) return { ok: false, message: refusal };
  await saveSetting("slotVoices", Object.keys(next).length ? JSON.stringify(next) : "", userId);
  return { ok: true, message: choice === "default" ? "Saved. This slot plays as today." : `Saved. With no recording on the line, this slot is said in ${choice === "puck" ? "Puck" : "Achird"}.` };
}
