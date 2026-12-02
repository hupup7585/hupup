/**
 * New plan 9C item 28 (Abraham, Dec 2, 2026): welcome back (an unfinished cart from an earlier call), set on Phone
 * settings. Defaults are today's: on; only this number's last call (1); no limit on how many days back (0).
 */
export const WELCOME_CALLS_MAX = 10;
export const WELCOME_DAYS_MAX = 365;
const int = (v: unknown, d: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : d;
};
export function welcomeBack(s: Record<string, unknown> | undefined) {
  const x = s ?? {};
  return {
    on: !(x.phoneWelcomeBackOn === false || x.phoneWelcomeBackOn === "false"),
    calls: int(x.phoneWelcomeBackCalls, 1, 1, WELCOME_CALLS_MAX),
    days: int(x.phoneWelcomeBackDays, 0, 0, WELCOME_DAYS_MAX),
  };
}
