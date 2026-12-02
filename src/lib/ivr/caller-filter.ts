import { toE164 } from "@/lib/phone";

/** Caller blocking (plan Round 8A item 13). Checked before the greeting; blocked callers get a busy signal. */
export type BlockRule = { pattern: string; note: string };

/** New plan 9C item 32 (Abraham, Dec 2, 2026): today's withheld list, the default of phoneWithheldList (Phone settings). A
    blank caller ID always counts as withheld (locked). */
export const WITHHELD_DEFAULT = ["anonymous", "restricted", "unknown", "unavailable", "private", "+266696687", "+86282452253", "+8656696"];
export const BLOCKED_ACTIONS = ["busy", "line", "voicemail"] as const;
export type BlockedAction = (typeof BLOCKED_ACTIONS)[number];
export function withheldWords(s: Record<string, unknown> | undefined): string[] {
  const raw = s?.phoneWithheldList;
  if (typeof raw !== "string") return WITHHELD_DEFAULT;
  return raw.split(/[\n,]+/).map((w) => w.trim().toLowerCase()).filter(Boolean);
}
export function blockedCallerRule(s: Record<string, unknown> | undefined): { action: BlockedAction; line: string } {
  const a = String(s?.phoneBlockedAction ?? "busy");
  const line = typeof s?.phoneBlockedLine === "string" ? s.phoneBlockedLine.trim() : "";
  const action = (BLOCKED_ACTIONS as readonly string[]).includes(a) ? (a as BlockedAction) : "busy";
  return { action: action === "line" && !line ? "busy" : action, line };
}

export function parseBlockList(text: string): BlockRule[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [pattern, ...rest] = l.split("|");
      return { pattern: normalizePattern(pattern.trim()), note: rest.join("|").trim() };
    })
    .filter((r) => r.pattern);
}

/** Exact numbers become E.164; patterns keep * and ? (digits only otherwise); "withheld" stays as is. */
export function normalizePattern(p: string): string {
  if (/^withheld$/i.test(p)) return "withheld";
  if (/[*?]/.test(p)) {
    const s = p.replace(/[^\d*?+]/g, "");
    return /^\+/.test(s) ? s : `+1${s}`;
  }
  return toE164(p) ?? "";
}

export function isWithheld(from: string | null | undefined, words: string[] = WITHHELD_DEFAULT) {
  const f = (from || "").trim().toLowerCase();
  return f === "" || words.includes(f);
}

/** The first rule that matches this caller, or null. */
export function matchBlock(from: string | null | undefined, rules: BlockRule[], words: string[] = WITHHELD_DEFAULT): BlockRule | null {
  const withheld = isWithheld(from, words);
  const num = withheld ? null : toE164(from || "") || (from || "").trim();
  for (const r of rules) {
    if (r.pattern === "withheld") {
      if (withheld) return r;
      continue;
    }
    if (!num) continue;
    const re = new RegExp(`^${r.pattern.replace(/[+]/g, "\\+").replace(/\*/g, "\\d*").replace(/\?/g, "\\d")}$`);
    if (re.test(num)) return r;
  }
  return null;
}
