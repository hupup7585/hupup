import { describe, expect, it, vi } from "vitest";

/* Settings plan, step 4: a switch (tick) per Dashboard card, Owner only; warnings always show. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const who = { role: "owner" as string };
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  requireOwner: async () => {
    if (who.role !== "owner") throw new Error("Owner only");
    return { userId: 1, role: "owner", name: "T" };
  },
}));
vi.mock("next/navigation", () => ({ redirect: () => undefined, notFound: () => undefined }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

import { readFileSync } from "node:fs";
import { DASHBOARD_CARDS, dashboardCardsOff } from "@/lib/dashboard-cards";
import { clearSettingsCache, getSettings } from "@/lib/settings";
import { saveDashboardCardsAction } from "@/app/admin/(app)/dashboard-cards-actions";

describe("Dashboard: cards shown", () => {
  it("every card is on to start; unticked cards are saved as hidden", async () => {
    expect(Object.keys(DASHBOARD_CARDS)).toHaveLength(8);
    expect(dashboardCardsOff("")).toEqual(new Set());
    const f = new FormData();
    for (const c of Object.keys(DASHBOARD_CARDS)) if (c !== "journey" && c !== "charts") f.append("card", c);
    await saveDashboardCardsAction(f);
    clearSettingsCache();
    expect(dashboardCardsOff((await getSettings()).dashboardCardsOff)).toEqual(new Set(["charts", "journey"]));
    expect(dashboardCardsOff("nope\ncalls")).toEqual(new Set(["calls"]));
  });

  it("only the Owner can change them; each card on the page follows its switch; warnings are not switchable", async () => {
    who.role = "secretary";
    await expect(saveDashboardCardsAction(new FormData())).rejects.toThrow();
    who.role = "owner";
    const page = readFileSync("src/app/admin/(app)/page.tsx", "utf8");
    for (const c of Object.keys(DASHBOARD_CARDS)) expect(page).toMatch(new RegExp(`on\\("${c}"\\)`));
    expect(page).toContain("data-sola-warning");
    expect(page).not.toMatch(/on\("sola/);
    expect(page).toContain("data-dashboard-cards");
  });
});
