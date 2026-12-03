/**
 * New plan 9C item 20 (Abraham, Dec 2, 2026): voicemail box choices beyond the box's own row, edited on
 * Admin > Phone > Voicemail Boxes (Owner only; every save in the settings history, Undo on the page). Kept in one
 * setting (vmBoxRules, JSON) so no database change is needed. Blank = today's behavior:
 * - greetings by today's rule (key 9: the feedback greeting; open: the standard greeting; closed: the after-hours one);
 * - silence: the phone timer "Voicemail: seconds of silence" for every box;
 * - the MP3: attached to alert emails; in alert texts only with the "Voicemail sound file in the alert text" switch;
 * - each key uses its own box (0 and the rest: Main).
 * A removed box is only hidden and switched off: its messages are kept (no data is ever deleted).
 */
export type BoxRule = {
  greetOpen?: string;
  greetAfter?: string;
  greetShabbos?: string;
  greetYomTov?: string;
  /** times the greeting starts over after a key that is not pound (missing: the phone timer for every box) */
  restarts?: number;
  /** seconds of silence that end a message in this box */
  silence?: number;
  /** false: no MP3 on alert emails for this box (today: attached) */
  mp3Email?: boolean;
  /** true / false: the MP3 in alert texts for this box (missing: the switch for every box) */
  mp3Text?: boolean;
  /** P83 (decided Nov 10: after pound, 1 send, 2 listen, 3 re-record): false = pound sends the message at once */
  review?: boolean;
  removed?: boolean;
};
export type VmBoxRules = { boxes: Record<string, BoxRule>; keys: Record<string, number> };

/** The keys that lead to a voicemail box: main-menu 0, the ring lines and 9 (feedback). */
export const VM_KEYS = ["0", "2", "4", "5", "6", "8", "9"] as const;
export const SILENCE_MIN = 3;
export const SILENCE_MAX = 30;
export const GREETING_FIELDS = ["greetOpen", "greetAfter", "greetShabbos", "greetYomTov"] as const;

const obj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const slot = (v: unknown) => (typeof v === "string" && /^[a-z0-9_]{1,80}$/.test(v) && v !== "none" ? v : undefined);

export function parseVmBoxRules(text: unknown): VmBoxRules {
  let raw: unknown;
  try {
    raw = JSON.parse(String(text ?? "").trim() || "{}");
  } catch {
    raw = {};
  }
  const out: VmBoxRules = { boxes: {}, keys: {} };
  if (!obj(raw)) return out;
  if (obj(raw.boxes))
    for (const [id, r] of Object.entries(raw.boxes)) {
      if (!/^\d+$/.test(id) || !obj(r)) continue;
      const b: BoxRule = {};
      for (const f of GREETING_FIELDS) if (slot(r[f])) b[f] = r[f] as string;
      if (Number.isInteger(r.silence) && (r.silence as number) >= SILENCE_MIN && (r.silence as number) <= SILENCE_MAX) b.silence = r.silence as number;
      if (Number.isInteger(r.restarts) && (r.restarts as number) >= 0 && (r.restarts as number) <= 10) b.restarts = r.restarts as number;
      if (typeof r.mp3Email === "boolean") b.mp3Email = r.mp3Email;
      if (typeof r.mp3Text === "boolean") b.mp3Text = r.mp3Text;
      if (r.review === false) b.review = false;
      if (r.removed === true) b.removed = true;
      if (Object.keys(b).length) out.boxes[id] = b;
    }
  if (obj(raw.keys))
    for (const [k, id] of Object.entries(raw.keys)) if ((VM_KEYS as readonly string[]).includes(k) && Number.isInteger(id) && (id as number) > 0) out.keys[k] = id as number;
  return out;
}

export const boxRule = (settings: Record<string, unknown>, boxId: number): BoxRule => parseVmBoxRules(settings.vmBoxRules).boxes[String(boxId)] ?? {};

/** The greeting override for a box in this situation, or null (today's rule). */
export function boxGreeting(rule: BoxRule, when: "open" | "after" | "Shabbes" | "Yom Tov"): string | null {
  const k = when === "open" ? "greetOpen" : when === "after" ? "greetAfter" : when === "Shabbes" ? "greetShabbos" : "greetYomTov";
  return rule[k] ?? null;
}
