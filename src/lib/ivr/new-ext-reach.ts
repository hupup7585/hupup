import { PROMPTS, promptWaiting, type PromptKey, type PromptOverrides } from "@/lib/ivr/prompts";
import { extraRoute, parseExtraLines } from "@/lib/ivr/routing";

/*
 * P33 (Abraham through Hark, Dec 3, 2026, 11:25 PM ET): how callers reach a new extension (one added in Admin) is a
 * choice in Admin, "How callers reach new extensions":
 *  - operator (the starting value, today): the caller asks the operator, who transfers; the main menu is unchanged.
 *  - menu_key: a new main-menu key for extensions (Admin "Added Extensions: Main Menu Key", pound), then the number.
 *  - typed: the caller types the extension number at the main menu.
 * Options 2 and 3 need new main-menu words. Their slots are EMPTY and waiting: no words are written or recorded here.
 * Admin refuses options 2 and 3 until every slot it needs has words that Abraham approved; the phone checks the same
 * thing on every call, so with empty or waiting words the main menu stays exactly as today.
 */
export type NewExtReach = "operator" | "menu_key" | "typed";
export const NEW_EXT_REACH: readonly NewExtReach[] = ["operator", "menu_key", "typed"];
export const NEW_EXT_BLOCKED_NOTE = "needs approved main-menu words";

/** The word slots each option needs (all empty and waiting until Abraham fills and approves them). */
export const NEW_EXT_WORDS: Record<Exclude<NewExtReach, "operator">, PromptKey[]> = {
  menu_key: ["ext33_menu_key", "ext33_enter_number"] as PromptKey[],
  typed: ["ext33_typed"] as PromptKey[],
};

export function newExtReach(s: Record<string, unknown>): NewExtReach {
  const v = String(s.newExtReach ?? "operator");
  return (NEW_EXT_REACH as readonly string[]).includes(v) ? (v as NewExtReach) : "operator";
}

/** Every slot the option needs has words (from Admin) and they are approved. */
export function newExtWordsReady(o: PromptOverrides, mode: NewExtReach): boolean {
  if (mode === "operator") return true;
  // words typed in Admin, or an uploaded recording (phone audit, Dec 4, 2026), and approved
  return NEW_EXT_WORDS[mode].every((k) => Boolean((o[k]?.text ?? PROMPTS[k].text).trim() || o[k]?.audioUrl || o[k]?.recordingId) && !promptWaiting(o, k));
}

/**
 * What else option 2 or 3 needs besides its words (phone audit, Dec 4, 2026): at least one added extension with a
 * line to ring; option 2 the pound key; option 3 no one-digit extension (it would be heard as a main-menu key).
 */
export function newExtSetupProblem(s: Record<string, unknown>, mode: NewExtReach): string | null {
  if (mode === "operator") return null;
  const lines = parseExtraLines(s.ringExtraLines).lines;
  if (!lines.some((l) => extraRoute(s, l.number))) return "there is no added extension with a line to ring yet (Phone settings, added extensions)";
  if (mode === "menu_key" && String(s.extMainKey ?? "#").trim() !== "#") return "the added extensions main menu key must be pound";
  if (mode === "typed" && lines.some((l) => l.number.length < 2)) return "an added extension has a one-digit number, which callers would reach as a main-menu key instead";
  return null;
}

/** The option that really runs on this call: option 2 or 3 only with approved words and at least one added extension. */
export function newExtLive(s: Record<string, unknown>, o: PromptOverrides): NewExtReach {
  const mode = newExtReach(s);
  if (mode === "operator" || !newExtWordsReady(o, mode)) return "operator";
  if (newExtSetupProblem(s, mode)) return "operator";
  return mode;
}

/** Admin's publish check (a draft may be saved; it is refused at publish): options 2 and 3 are refused until their words are filled and approved. */
export async function refuseNewExtReach(key: string, value: unknown): Promise<string | null> {
  if (key !== "newExtReach") return null;
  const mode = String(value ?? "") as NewExtReach;
  if (mode !== "menu_key" && mode !== "typed") return null;
  const { loadPromptOverrides } = await import("@/lib/ivr/prompts");
  if (newExtWordsReady(await loadPromptOverrides(), mode)) {
    const { getSettings } = await import("@/lib/settings");
    const problem = newExtSetupProblem((await getSettings()) as Record<string, unknown>, mode);
    return problem ? `This option cannot be turned on yet: ${problem}. It stays on Operator Only.` : null;
  }
  return `This option cannot be turned on yet: it ${NEW_EXT_BLOCKED_NOTE}: ${NEW_EXT_WORDS[mode].join(", ")} on Hotline prompts must have words that Abraham approved first. It stays on Operator Only.`;
}
