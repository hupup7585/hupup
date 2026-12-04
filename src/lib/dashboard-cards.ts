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
  todayOps: "Today (deliveries and pickups done so far, who drives, stops today or tomorrow without a driver)", // CR-16-1/16-6
} as const;
export type OptInCard = keyof typeof OPT_IN_CARDS;

export function dashboardCardsOptIn(value: unknown): Set<OptInCard> {
  return new Set(String(value ?? "").split("\n").map((s) => s.trim()).filter((k): k is OptInCard => k in OPT_IN_CARDS));
}

/**
 * Decided item A13 (Abraham, Nov 29, 2026): one Dashboard for everyone who may open it (the default). The listed
 * alternative, per-user layouts (dashboardPerUser, All Settings, System, Off): each person's own "Cards Shown", kept in
 * dashboardCardsByUser ({"<user id>": {"off": "...", "optIn": "..."}}); someone who has not saved their own yet sees
 * the shared choice.
 */
type St = Record<string, unknown> | null | undefined;
export const dashboardPerUser = (st: St) => st?.dashboardPerUser === true;
export function cardsByUser(st: St): Record<string, { off: string; optIn: string }> {
  try {
    const v = JSON.parse(String(st?.dashboardCardsByUser ?? "") || "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Record<string, { off: string; optIn: string }> = {};
    for (const [k, e] of Object.entries(v as Record<string, { off?: unknown; optIn?: unknown }>)) if (/^\d+$/.test(k) && e && typeof e === "object") out[k] = { off: String(e.off ?? ""), optIn: String(e.optIn ?? "") };
    return out;
  } catch {
    return {};
  }
}
/** The Cards Shown in force for this person: their own when per-user layouts are on and they saved one, else the shared. */
export function cardsFor(st: St, userId: number | null): { off: string; optIn: string; own: boolean } {
  const mine = dashboardPerUser(st) && userId !== null ? cardsByUser(st)[String(userId)] : undefined;
  return mine ? { ...mine, own: true } : { off: String(st?.dashboardCardsOff ?? ""), optIn: String(st?.dashboardCardsOptIn ?? ""), own: false };
}
