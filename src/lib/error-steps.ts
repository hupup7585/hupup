/**
 * New plan 9C item 31 (Abraham, Dec 2, 2026): what the phone does on a system error, set on Phone settings > Errors.
 * Defaults are today's: a step that fails says tech_error and hangs up (after the goodbye lines); an unknown step says
 * went_wrong and goes to the main menu. The line is any recording slot; the action is hang up, operator, voicemail or
 * the main menu.
 */
export const ERROR_ACTIONS = ["hangup", "operator", "voicemail", "menu"] as const;
export type ErrorAction = (typeof ERROR_ACTIONS)[number];
export const ERROR_ACTION_LABELS: Record<ErrorAction, string> = { hangup: "Hang Up", operator: "Ring the Operator", voicemail: "Voicemail", menu: "Main Menu" };
const act = (v: unknown, d: ErrorAction): ErrorAction => ((ERROR_ACTIONS as readonly string[]).includes(String(v)) ? (v as ErrorAction) : d);
const line = (v: unknown, d: string) => (typeof v === "string" && v.trim() ? v.trim() : d);
export function errorSteps(s: Record<string, unknown> | undefined) {
  const x = s ?? {};
  return {
    line: line(x.phoneErrorLine, "tech_error"),
    action: act(x.phoneErrorAction, "hangup"),
    unknownLine: line(x.phoneUnknownStepLine, "went_wrong"),
    unknownAction: act(x.phoneUnknownStepAction, "menu"),
  };
}
