import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ACTIONS } from "@/lib/permissions";

/* New plan WF-4.1 (Website-First p.5, Dec 3, 2026): "Dashboard cards must respect each user's permissions." The Owner
   sees every card as today; anyone else the Owner lets open the Dashboard sees the sales and money cards only with the
   tick "Dashboard: Sales and Money Figures", and the orders CSV only with Books. Checked on the server: the figures of
   a hidden card are never even worked out for that person. */
const page = readFileSync("src/app/admin/(app)/page.tsx", "utf8");

describe("Dashboard cards follow permissions (WF-4.1)", () => {
  it("there is a tick for the money cards, unticked for every role until the Owner ticks it", () => {
    expect(ACTIONS.find((a) => a.key === "action:dashboardMoney")?.label).toBe("Dashboard: Sales and Money Figures");
    const presets = readFileSync("src/lib/staff-perms.ts", "utf8") + readFileSync("src/lib/permissions.ts", "utf8");
    expect(presets.match(/action:dashboardMoney/g)?.length).toBe(1); // only declared, never given by a preset
  });
  it("the sales figures are only worked out for the Owner or a person with the tick", () => {
    for (const q of ["kpis(from, to, flt)", "weeklyRevenue(today)", "leaderboard(from, to, 6, flt)", "channelSplit(from, to, flt)"]) expect(page).toContain(`(ok ? ${q} :`);
    expect(page).toMatch(/if \(staff\.role === "owner"\) return true;\s*return \(await import\("@\/lib\/staff-perms"\)\)\.can\(staff as never, "action:dashboardMoney"\)/);
  });
  it("without the tick the figures and charts cards are off; the CSV button shows only with Books", () => {
    expect(page).toContain('if (!moneyOk) for (const c of ["numbers", "charts"] as DashboardCard[]) off.add(c);');
    expect(page).toContain("{csvOk && <a href={`/api/admin/orders.csv");
    expect(readFileSync("src/app/api/admin/orders.csv/route.ts", "utf8")).toContain("canUseBooks(staff)");
  });
});
