import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { orderNumber } from "@/lib/order-number";
import { sheetRows } from "@/lib/pull-sheet";

/* Admin deep audit (Dec 4, 2026): Admin screens showed the order's inside id as its number ("Order number 10001" for the
   order everyone else calls 11001): Pull Sheet (page and download), Scan history, Sales Reps, Reports' problems,
   Documents, the project's other orders, Team trade requests, the documents bundle, Copy Order and documents to sign. */
const FILES = [
  "src/app/admin/(app)/pull-sheet/page.tsx",
  "src/app/admin/(app)/scan/page.tsx",
  "src/app/admin/(app)/units/page.tsx",
  "src/app/admin/(app)/offers/page.tsx",
  "src/app/admin/(app)/sales-reps/page.tsx",
  "src/app/admin/(app)/reports/page.tsx",
  "src/app/admin/(app)/documents/[id]/page.tsx",
  "src/app/admin/(app)/documents/page.tsx",
  "src/app/admin/(app)/orders/[id]/OrderExtrasBox.tsx",
  "src/app/admin/(app)/team/page.tsx",
  "src/app/api/admin/order-docs/[orderId]/route.ts",
  "src/lib/order-copy.ts",
  "src/app/admin/deliveries/MyTeamBox.tsx",
  "src/lib/route-planner.ts",
  "src/lib/sign-docs.ts",
];

describe("Admin deep audit: order numbers, never the inside id", () => {
  it("no 'Order number' followed by a bare id on these screens", () => {
    const bad = FILES.flatMap((f) =>
      [...readFileSync(f, "utf8").matchAll(/[Oo]rder number (\{|\$\{)([^}]*\)?)\}/g)].filter((m) => !m[2].includes("orderNumber(")).map((m) => `${f}: ${m[0]}`),
    );
    expect(bad).toEqual([]);
  });
  it("the Pull Sheet download's Order column is the order number", () => {
    const rows = sheetRows([{ orderId: 5, kind: "delivery", time: null, driverId: null, customer: "A", status: "CONFIRMED", closed: false, lines: [{ category: "C", name: "N", qty: 1, stage: "Pulled", changed: false } as never] }]);
    expect(rows[0][0]).toBe(orderNumber(5));
    expect(orderNumber(5)).not.toBe("5");
  });
  it("boxes where staff type an order number read it as the order number (Scan, Post-Event Survey)", () => {
    const scan = readFileSync("src/app/admin/(app)/scan/actions.ts", "utf8");
    expect(scan).toMatch(/orderIdFromParam\(String\(fd\.get\("orderId"\)/);
    const team = readFileSync("src/app/admin/(app)/team/actions.ts", "utf8");
    const survey = team.slice(team.indexOf("export async function surveyAction"), team.indexOf("export async function eventReportAction"));
    expect(survey).toContain("orderIdFromParam(");
    expect(survey).not.toContain('id(fd, "orderId")');
  });
});
