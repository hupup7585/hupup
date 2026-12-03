import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check A-32 (Abraham, Dec 2, 2026, 8:40 PM ET): Activity filters (person, action, order number, dates, settings
   changes only) and an Excel / CSV download of exactly what the filters find. */
const who = vi.hoisted(() => ({ s: { userId: null as number | null, role: "owner", name: "Owner" } }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => who.s }));

import { db, schema } from "@/lib/db";
import { activityRows, activitySheet } from "@/lib/activity-log";
import { GET } from "@/app/api/admin/activity/export/route";

beforeAll(async () => {
  await db.insert(schema.auditLog).values([
    { userId: null, action: "order.status", entityType: "order", entityId: "10001", after: { to: "CONFIRMED" } },
    { userId: null, action: "order.status", entityType: "order", entityId: "10002", after: { to: "CANCELLED" } },
    { userId: null, action: "settings.business_numbers_saved", entityType: "settings", entityId: "businessNumbers", after: { x: 1 } },
  ]);
});

describe("A-32: Activity filters and download", () => {
  it("an order number finds that order's rows; settings only shows settings changes", async () => {
    expect((await activityRows({ order: "11001" })).map((r) => r.entity_id)).toEqual(["10001"]);
    expect((await activityRows({ order: "#11,002" })).map((r) => r.entity_id)).toEqual(["10002"]);
    const st = await activityRows({ settings: "1" });
    expect(st.map((r) => r.action)).toContain("settings.business_numbers_saved");
    expect(st.every((r) => r.action.startsWith("settings.") || r.action.startsWith("config.") || r.entity_type === "settings")).toBe(true);
    expect(st.some((r) => r.action === "order.status")).toBe(false);
    expect((await activityRows({})).length).toBeGreaterThanOrEqual(3);
  });
  it("the download has the same rows; Owner only (or the Activity tick)", async () => {
    const sheet = activitySheet(await activityRows({ order: "11001" }));
    expect(sheet.header).toEqual(["When (Eastern)", "Who", "Role", "Action", "Item", "Before", "After"]);
    expect(sheet.rows[0].slice(3)).toEqual(["order status", "order 10001", "", '{"to":"CONFIRMED"}']);
    const csv = await (await GET(new Request("https://x/api/admin/activity/export?order=11001&format=csv"))).text();
    expect(csv).toContain("order 10001");
    expect(csv).not.toContain("order 10002");
    const x = await GET(new Request("https://x/api/admin/activity/export?format=xlsx"));
    expect(x.headers.get("content-type")).toContain("spreadsheetml");
    who.s = { userId: 999, role: "secretary", name: "Leah" };
    expect((await GET(new Request("https://x/api/admin/activity/export"))).status).toBe(403);
    who.s = { userId: null, role: "owner", name: "Owner" };
  });
});
