/*
 * Phone idea #1, speak instead of press (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off). Already built: the
 * speaking steps (name, address, email) with Twilio or Google speech (Admin "speechRecognition"). Menus are keys only
 * (Abraham). New here: on a one-key menu the caller may also say the key ("one", "press two", "star", "pound").
 * Admin "phoneSpeakKeys": "off" (today, keys only), "main_menu" (the main menu only) or "every_menu" (every one-key
 * menu). No new words. Cost: Twilio speech recognition on each menu where it is on, about $0.02 for each 15 seconds
 * of listening (only while the caller speaks or the menu waits).
 */
const WORDS: Record<string, string> = {
  zero: "0", oh: "0", one: "1", won: "1", two: "2", to: "2", too: "2", three: "3", four: "4", for: "4", five: "5",
  six: "6", seven: "7", eight: "8", ate: "8", nine: "9", star: "*", asterisk: "*", pound: "#", hash: "#",
};
export const SPEAK_HINTS = "one, two, three, four, five, six, seven, eight, nine, zero, star, pound";

/** The key a caller said ("press 3", "three", "number one", "star"), or null when it is not exactly one key. */
export function spokenKey(text: string | null | undefined): string | null {
  const words = String(text ?? "").toLowerCase().replace(/[^a-z0-9*# ]+/g, " ").split(/\s+/).filter(Boolean)
    .filter((w) => !["press", "number", "key", "the", "please", "option", "i", "want", "um", "uh"].includes(w));
  if (words.length !== 1) return null;
  const w = words[0];
  if (/^[0-9*#]$/.test(w)) return w;
  return WORDS[w] ?? null;
}

export function speakMode(s: Record<string, unknown>): "off" | "main_menu" | "every_menu" {
  const v = String(s.phoneSpeakKeys ?? "off");
  return v === "main_menu" || v === "every_menu" ? v : "off";
}

/** Lets one-key waits hear a spoken key too (marks their action with sk=1). */
export function addSpeech(xml: string, mode: "main_menu" | "every_menu"): string {
  return xml.replace(/<Gather ([^>]*)>/g, (tag, attrs: string) => {
    if (!/numDigits="1"/.test(attrs) || /input="[^"]*speech/.test(attrs)) return tag;
    const m = attrs.match(/action="([^"]*)"/);
    if (!m) return tag;
    if (mode === "main_menu" && !/\/api\/voice\/menu-choice(\?|$)/.test(m[1].replace(/&amp;/g, "&"))) return tag;
    const a = m[1].includes("?") ? m[1].replace("?", "?sk=1&amp;") : `${m[1]}?sk=1`;
    const out = attrs.replace(m[0], `action="${a}"`).replace(/input="[^"]*"/, 'input="dtmf speech"');
    return `<Gather ${/input="/.test(out) ? out : `input="dtmf speech" ${out}`} speechTimeout="auto" hints="${SPEAK_HINTS}">`;
  });
}
