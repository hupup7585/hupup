/**
 * New plan 9A items 1 to 3 (Abraham, Dec 2, 2026, 1:34 AM ET): what happens when a caller presses no key or a wrong
 * key, editable in Admin (All settings, group "Phone: timing"). Every default is exactly today's behavior:
 * - main menu, no key: "no_input_final", then hang up (after the plays and seconds in the phone timers);
 * - every other screen, no key: "no_choice" and the screen again; after the no-key minute "no_input_final", hang up;
 * - wrong key: "not_valid" and the same screen, with no limit.
 * The lines are recording slots (Hotline prompts), so their words keep the draft, approve and version history there.
 */
export const END_ACTIONS = ["hangup", "operator", "voicemail", "menu"] as const;
export type EndAction = (typeof END_ACTIONS)[number];
/** Item 5: the spoken questions that can be set to keypad only. */
export const KEYPAD_ONLY_FIELDS = ["name", "email"] as const;
export const MENU_END_ACTIONS = ["hangup", "operator", "voicemail"] as const;
/** Voicemail boxes a no-key or wrong-key ending can use: Main, or an extension's box (the ring keys, and 9). */
export const END_BOXES = ["main", "2", "4", "5", "6", "8", "9"] as const;

/** One screen's own values (Phone screens > the screen > Timing). Anything not given uses the default for all. */
export type ScreenTiming = { wait?: number; end?: number; line?: string; ending?: EndAction; endLine?: string };

export type NoKeyRules = {
  menuEnding: EndAction;
  menuEndLine: string | null;
  noKeyLine: string | null;
  ending: EndAction;
  endLine: string | null;
  box: (typeof END_BOXES)[number];
  wrongLine: string | null;
  wrongLimit: number;
  wrongEnding: EndAction;
  wrongEndLine: string | null;
  screens: Record<string, ScreenTiming>;
  /** Item 5: spoken questions answered on the keypad only (name, email). */
  keypadOnly: ("name" | "email")[];
  /** Item 6: tries at the rental terms before the call ends (2 today). */
  termsTries: number;
  /** Item 6: no key on the order texts question: no texts (today), or ask once more. Never yes. */
  smsConsentNoKey: "no" | "repeat";
  /** Item 6: no key on box 140 (card, or 0 for a link): the card (today) or the link. */
  cardOptionNoKey: "card" | "link";
  /** Item 6: no key on "press 1 to pay by card, 2 for a link": the link (today) or the card. */
  payChoiceNoKey: "link" | "card";
};

type St = Record<string, unknown>;
const str = (v: unknown) => String(v ?? "").trim();
/** A line setting: a slot name, or "none" (or blank) for no line. Unknown names fall back to the default. */
const line = (v: unknown, def: string, known: (k: string) => boolean): string | null => {
  const s = str(v);
  if (s === "none" || (s === "" && v !== undefined && v !== null)) return null;
  return s && known(s) ? s : def === "none" ? null : def;
};
const pick = <T extends string>(v: unknown, list: readonly T[], def: T): T => ((list as readonly string[]).includes(str(v)) ? (str(v) as T) : def);

const SCREEN_KEYS = ["wait", "end", "line", "ending", "endline"] as const;

/**
 * The per-screen list: one screen a line, "screen: wait=8, end=120, line=no_choice, ending=menu, endline=none".
 * Returns the values, or the first problem in words (for the Admin check).
 */
export function parseScreenTiming(text: string, known: (k: string) => boolean = () => true): { screens: Record<string, ScreenTiming>; problem: string | null } {
  const screens: Record<string, ScreenTiming> = {};
  const lines = String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const l of lines) {
    const m = l.match(/^([a-z0-9-]+)\s*:\s*(.+)$/i);
    if (!m) return { screens, problem: `"${l}": start with the screen name and a colon, for example "cart: wait=8".` };
    const name = m[1];
    if (screens[name]) return { screens, problem: `The screen "${name}" is listed twice.` };
    const t: ScreenTiming = {};
    for (const part of m[2].split(",").map((p) => p.trim()).filter(Boolean)) {
      const kv = part.match(/^([a-z]+)\s*=\s*(\S+)$/i);
      const k = kv?.[1].toLowerCase();
      if (!kv || !(SCREEN_KEYS as readonly string[]).includes(k!)) return { screens, problem: `"${part}" on ${name}: use wait, end, line, ending or endline, like wait=8.` };
      const v = kv[2];
      if (k === "wait") {
        const n = Number(v);
        if (!Number.isInteger(n) || n < 2 || n > 30) return { screens, problem: `wait on ${name}: a whole number of seconds from 2 to 30.` };
        t.wait = n;
      } else if (k === "end") {
        const n = Number(v);
        if (!Number.isInteger(n) || n < 20 || n > 600) return { screens, problem: `end on ${name}: a whole number of seconds from 20 to 600.` };
        t.end = n;
      } else if (k === "ending") {
        if (!(END_ACTIONS as readonly string[]).includes(v)) return { screens, problem: `ending on ${name}: one of ${END_ACTIONS.join(", ")}.` };
        t.ending = v as EndAction;
      } else {
        if (v !== "none" && !known(v)) return { screens, problem: `${k} on ${name}: "${v}" is not a recording slot (use a slot name from Hotline prompts, or none).` };
        if (k === "line") t.line = v;
        else t.endLine = v;
      }
    }
    screens[name] = t;
  }
  return { screens, problem: null };
}

export function noKeyRules(st: St, known: (k: string) => boolean = () => true): NoKeyRules {
  const limit = Number(str(st.phoneWrongKeyLimit));
  return {
    menuEnding: pick(st.phoneMenuNoKeyEnd, MENU_END_ACTIONS, "hangup"),
    menuEndLine: line(st.phoneMenuNoKeyEndLine, "no_input_final", known),
    noKeyLine: line(st.phoneNoKeyLine, "no_choice", known),
    ending: pick(st.phoneNoKeyEnd, END_ACTIONS, "hangup"),
    endLine: line(st.phoneNoKeyEndLine, "no_input_final", known),
    box: pick(st.phoneNoKeyVoicemailBox, END_BOXES, "main"),
    wrongLine: line(st.phoneWrongKeyLine, "not_valid", known),
    wrongLimit: Number.isInteger(limit) && limit >= 0 && limit <= 10 ? limit : 0,
    wrongEnding: pick(st.phoneWrongKeyEnd, END_ACTIONS, "operator"),
    wrongEndLine: line(st.phoneWrongKeyEndLine, "none", known),
    screens: parseScreenTiming(str(st.phoneScreenTiming), known).screens,
    termsTries: (() => {
      const t = Number(str(st.phoneTermsTries));
      return Number.isInteger(t) && t >= 1 && t <= 10 ? t : 2;
    })(),
    smsConsentNoKey: pick(st.phoneSmsConsentNoKey, ["no", "repeat"] as const, "no"),
    cardOptionNoKey: pick(st.phoneCardOptionNoKey, ["card", "link"] as const, "card"),
    payChoiceNoKey: pick(st.phonePayChoiceNoKey, ["link", "card"] as const, "link"),
    keypadOnly: KEYPAD_ONLY_FIELDS.filter((f) => str(st.phoneKeypadOnly).split(/[\s,]+/).includes(f)),
  };
}
