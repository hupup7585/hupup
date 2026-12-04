import { hasContraction } from "@/lib/contraction-check";
import { ordinalWords } from "@/lib/spoken-words";

/**
 * Recording Studio, Make from Text (items 11, 23, 24, 29, 30). No database and no network here, so the editor and the
 * server share it. Making a clip calls Google Text-to-Speech, which is in src/lib/studio/tts.ts behind the paid switch.
 */

/** Every Google Chirp 3 HD voice name (male and female). Each is offered in the English locales below. */
export const CHIRP3_NAMES = [
  "Achernar", "Achird", "Algenib", "Algieba", "Alnilam", "Aoede", "Autonoe", "Callirrhoe", "Charon", "Despina", "Enceladus", "Erinome", "Fenrir", "Gacrux", "Iapetus",
  "Kore", "Laomedeia", "Leda", "Orus", "Puck", "Pulcherrima", "Rasalgethi", "Sadachbia", "Sadaltager", "Schedar", "Sulafat", "Umbriel", "Vindemiatrix", "Zephyr", "Zubenelgenubi",
] as const;
export const ENGLISH_LOCALES = ["en-US", "en-GB", "en-AU", "en-IN"] as const;
export const DEFAULT_STUDIO_VOICE = "en-US-Chirp3-HD-Puck";
/** Every English voice the studio offers, Puck first (the hotline voice). */
export const STUDIO_VOICES: string[] = [DEFAULT_STUDIO_VOICE, ...ENGLISH_LOCALES.flatMap((l) => CHIRP3_NAMES.map((n) => `${l}-Chirp3-HD-${n}`)).filter((v) => v !== DEFAULT_STUDIO_VOICE)];
export const isStudioVoice = (v: string) => STUDIO_VOICES.includes(v) || /^en-[A-Z]{2}-[A-Za-z0-9]+-[A-Za-z0-9]+$/.test(v);
export const voiceLabel = (v: string) => {
  const m = v.match(/^(en-[A-Z]{2})-Chirp3-HD-(\w+)$/);
  return m ? `${m[2]} (${m[1]})` : v;
};

/** Item 9: Puck clips are made 5 percent slower (95 percent), unless the Owner changes it. */
export const PUCK_SPEED_DEFAULT = 95;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** A date the way the phone says it: "Sunday, December sixth" (Abraham's rule for spoken dates). */
export function spokenDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${DAYS[day]}, ${MONTHS[m - 1]} ${ordinalWords(d).join(" ")}`;
}

export type TextCheck = { level: "stop" | "warn"; message: string };

const MONTH_RE = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";

/**
 * Item 30: the checks before a clip is made. "stop" blocks making it (contractions; dates not written in words);
 * "warn" is shown but the Owner may go on ("Oops", "sorry" more than once, "we will be happy to help you").
 */
export function checkText(text: string): TextCheck[] {
  const t = text.trim();
  const out: TextCheck[] = [];
  if (!t) return [{ level: "stop", message: "Type the words first." }];
  if (hasContraction(t)) out.push({ level: "stop", message: "No contractions: write the words in full (you are, we will, do not)." });
  if (/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/.test(t) || /\b\d{4}-\d{2}-\d{2}\b/.test(t)) out.push({ level: "stop", message: 'Write dates in words, like "Sunday, December sixth".' });
  else if (new RegExp(`\\b${MONTH_RE}\\s+\\d{1,2}(?:st|nd|rd|th)?\\b`, "i").test(t) || /\b\d{1,2}(?:st|nd|rd|th)\b/i.test(t)) out.push({ level: "stop", message: 'Write the day of the month in words, like "Sunday, December sixth".' });
  else if (new RegExp(`\\b${MONTH_RE.replace("\\.?", "")}\\s+(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|twenty-\\w+|thirtieth|thirty-first)\\b`, "i").test(t) && !new RegExp(`\\b(?:${DAYS.join("|")}),\\s+${MONTH_RE.replace("\\.?", "")}\\b`, "i").test(t))
    out.push({ level: "warn", message: 'Say the day of the week before the date, like "Sunday, December sixth".' });
  if (/\boops\b/i.test(t)) out.push({ level: "warn", message: 'Avoid "Oops" on the phone line.' });
  if ((t.match(/\bsorry\b/gi) ?? []).length > 1) out.push({ level: "warn", message: '"Sorry" is said more than once.' });
  if (/\bwe will be happy to help you\b/i.test(t)) out.push({ level: "warn", message: 'Avoid "we will be happy to help you".' });
  return out;
}
export const textBlocked = (checks: TextCheck[]) => checks.some((c) => c.level === "stop");

/**
 * Item 24: pauses, stress and speed for one part, written in the text with simple marks, turned into SSML:
 *   [pause 0.5]     a pause of half a second (0.1 to 3 seconds)
 *   *word*          stress the word
 *   {slow: words}   these words 10 percent slower; {fast: words} 10 percent faster; {90%: words} any speed
 * The exact text (with the marks) is what is kept with the clip.
 */
export const HAS_MARKS = /\[pause\s+[\d.]+\]|\*[^*\s][^*]*\*|\{(?:slow|fast|\d{2,3}%):/i;
const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export function marksToSsml(text: string): string {
  let s = xml(text);
  s = s.replace(/\[pause\s+([\d.]+)\]/gi, (_, n) => `<break time="${Math.round(Math.min(3, Math.max(0.1, Number(n) || 0.5)) * 1000)}ms"/>`);
  s = s.replace(/\*([^*\s][^*]*)\*/g, '<emphasis level="strong">$1</emphasis>');
  s = s.replace(/\{(slow|fast|(\d{2,3})%):\s*([^}]*)\}/gi, (_, kind: string, pct: string | undefined, words: string) => {
    const rate = pct ? Math.min(200, Math.max(50, Number(pct))) : kind.toLowerCase() === "slow" ? 90 : 110;
    return `<prosody rate="${rate}%">${words}</prosody>`;
  });
  return `<speak>${s}</speak>`;
}
/** The words alone (marks taken out), for the checks and for comparing with a slot's confirmed words. */
export const plainWords = (text: string) => text.replace(/\[pause\s+[\d.]+\]/gi, " ").replace(/\*([^*]+)\*/g, "$1").replace(/\{(?:slow|fast|\d{2,3}%):\s*([^}]*)\}/gi, "$1").replace(/\s+/g, " ").trim();

/** Item 29: templates with fill-in parts, like "We are closed on {day}." with sample values. */
export type Template = { name: string; text: string; samples: Record<string, string> };
export const FILL_IN = /\{\{\s*([a-z][\w ]{0,30}?)\s*\}\}/gi;
export const templateParts = (text: string) => [...new Set([...text.matchAll(FILL_IN)].map((m) => m[1].trim().toLowerCase()))];
export function fillTemplate(text: string, values: Record<string, string>): { text: string; missing: string[] } {
  const missing: string[] = [];
  const out = text.replace(FILL_IN, (_, k: string) => {
    const v = values[k.trim().toLowerCase()];
    if (v == null || v === "") { missing.push(k.trim().toLowerCase()); return `{{${k.trim()}}}`; }
    return v;
  });
  return { text: out, missing: [...new Set(missing)] };
}
export function cleanTemplates(raw: unknown): Template[] {
  return (Array.isArray(raw) ? raw : []).slice(0, 100).flatMap((t) => {
    const x = (t ?? {}) as Record<string, unknown>;
    const name = String(x.name ?? "").trim().slice(0, 80);
    const text = String(x.text ?? "").trim().slice(0, 2000);
    if (!name || !text) return [];
    const samples = Object.fromEntries(templateParts(text).map((k) => [k, String(((x.samples ?? {}) as Record<string, unknown>)[k] ?? "").slice(0, 200)]));
    return [{ name, text, samples }];
  });
}
