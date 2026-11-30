/**
 * The Dashboard cards the Owner can switch off (settings plan, step 4: "a switch per card"). Every card is on unless
 * switched off in the "Cards shown" box at the bottom of the Dashboard (the setting dashboardCardsOff holds the
 * switched-off cards, one per line). Warnings (online payments off, a service not set up) always show.
 */
export const DASHBOARD_CARDS = {
  tasks: "My tasks",
  inbox: "Inbox",
  failedTexts: "Texts that did not go out",
  numbers: "The four number cards (revenue, orders, fleet, today)",
  charts: "Revenue by event week and Leaderboard",
  calls: "Hotline calls",
  journey: "What callers ask for",
  upcoming: "Upcoming orders",
} as const;
export type DashboardCard = keyof typeof DASHBOARD_CARDS;

export function dashboardCardsOff(value: unknown): Set<DashboardCard> {
  return new Set(String(value ?? "").split("\n").map((s) => s.trim()).filter((k): k is DashboardCard => k in DASHBOARD_CARDS));
}
