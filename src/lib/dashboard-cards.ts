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

/**
 * New plan WF-4.1 (Website-First p.5, Dec 3, 2026): cards that are OFF until the Owner ticks them in "Cards shown" (the
 * setting dashboardCardsOptIn holds the ticked ones, one per line). Read only; they never change an order or money.
 */
export const OPT_IN_CARDS = {
  inventoryProblems: "Inventory problems (booked more than we have, sold out this week, units out of service)",
  moneyProblems: "Money problems (Needs Attention, balance due before the event, paid more than the total)",
  officeQueue: "Office to-do (staff holds still on, voicemails not heard yet, open tasks for each person)", // WF-4.1-1/5/6
  quotesWaiting: "Quotes waiting (Bookkeeping quotes not yet an invoice, with the ones past or near their date)", // WF-4.1-1/4
} as const;
export type OptInCard = keyof typeof OPT_IN_CARDS;

export function dashboardCardsOptIn(value: unknown): Set<OptInCard> {
  return new Set(String(value ?? "").split("\n").map((s) => s.trim()).filter((k): k is OptInCard => k in OPT_IN_CARDS));
}
