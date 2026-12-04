/**
 * A39 (Complete Rental System checklist p.24): scheduled texts. With Settings "Messages: Send Later" (scheduledTextsOn,
 * Off) on, the Owner's reply box in Messages takes a date and time (Eastern time). The text is saved as held with that
 * time and the held-texts job sends it then, under the usual texting rules (the same path as a text held for Shabbos).
 * Off, or the box left empty: the text goes at once (today).
 */
import { easternInput } from "@/lib/eastern-input";

export const SEND_LATER_MAX_DAYS = 30;

export function scheduledTextsOn(s: Record<string, unknown>): boolean {
  return s.scheduledTextsOn === true || s.scheduledTextsOn === "true";
}

/** The Send Later time from the form: none (send now), a time, or a problem to show. Pure apart from the clock. */
export function sendLaterTime(raw: string, s: Record<string, unknown>, now = new Date(), restAt: (d: Date) => boolean = () => false): { at: Date | null; error?: string } {
  const v = raw.trim();
  if (!v || !scheduledTextsOn(s)) return { at: null };
  const at = easternInput(v);
  if (!at) return { at: null, error: "Send Later: choose a date and a time." };
  if (at.getTime() <= now.getTime() + 60_000) return { at: null, error: "Send Later: choose a time at least a minute from now, or leave it empty to send now." };
  if (at.getTime() > now.getTime() + SEND_LATER_MAX_DAYS * 86_400_000) return { at: null, error: `Send Later: up to ${SEND_LATER_MAX_DAYS} days ahead.` };
  // audit Dec 4: never a time inside Shabbos or Yom Tov (a text scheduled at Twilio would otherwise go then)
  if (restAt(at)) return { at: null, error: "Send Later: that time is Shabbos or Yom Tov. Choose a time after it." };
  return { at };
}
