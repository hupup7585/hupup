import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Item 44 (new plan, Abraham, Dec 2, 2026): order statuses, delivery stages, unit statuses and conditions can be
   reordered, turned off and added to in Settings > Statuses. Locked entries stay on (R7); nothing changed = today (R5). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

import { getSettings } from "@/lib/settings";
import { ORDER_STATUSES, UNIT_STATUSES } from "@/lib/db/schema";
import { shownStatuses, statusList, statusListToSave, statusOn } from "@/lib/status-lists";
import { saveStatusListsAction, undoStatusListsAction } from "@/app/admin/(app)/owner-settings/statuses/actions";

const st = async () => (await getSettings()) as unknown as Record<string, unknown>;

describe("Item 44: statuses and stages", () => {
  it("with nothing changed shows today's lists in today's order", async () => {
    const s = await st();
    expect(shownStatuses("order", s)).toEqual([...ORDER_STATUSES]);
    expect(shownStatuses("unit", s)).toEqual([...UNIT_STATUSES]);
    expect(shownStatuses("stage", s)).toEqual(["booked", "out_for_delivery", "delivered", "out_for_pickup", "picked_up", "problem"]);
    expect(statusList("condition", s).map((c) => c.name)).toEqual(["Good", "Fair", "Poor"]);
  });

  it("locked entries stay on; added entries need a name and are not shown until connected", () => {
    const list = statusList("stage", {}).map((e) => ({ ...e, on: false }));
    const r = statusListToSave("stage", [...list, { id: "x_set_up_done", name: "Set up done", on: true, extra: true }]);
    expect(r.ok).toBe(true);
    const s = { statusLists: JSON.stringify({ stage: r.ok ? r.saved : {} }) };
    expect(shownStatuses("stage", s)).toEqual(["booked", "delivered", "picked_up", "problem"]);
    expect(statusList("stage", s).at(-1)).toMatchObject({ id: "x_set_up_done", name: "Set up done", extra: true });
    expect(statusListToSave("unit", [{ id: "x_lent", name: " ", on: true, extra: true }]).ok).toBe(false);
    expect(statusListToSave("condition", statusList("condition", {}).map((c) => ({ ...c, on: false }))).ok).toBe(false);
  });

  it("is saved by the Owner, logged, and undone; turning a stage off stops it", async () => {
    const s0 = await st();
    expect((await saveStatusListsAction({ stage: statusList("stage", s0) })).message).toBe("No changes.");
    const stage = statusList("stage", s0).map((e) => (e.id === "out_for_pickup" ? { ...e, on: false } : e));
    const order = statusList("order", s0).reverse();
    const cond = statusList("condition", s0).map((c) => (c.id === "poor" ? { ...c, name: "Needs work" } : c));
    expect((await saveStatusListsAction({ stage, order, condition: cond })).ok).toBe(true);
    const s = await st();
    expect(statusOn("stage", "out_for_pickup", s)).toBe(false);
    expect(shownStatuses("order", s)).toEqual([...ORDER_STATUSES].reverse());
    expect(statusList("condition", s).find((c) => c.id === "poor")!.name).toBe("Needs work");
    expect((await undoStatusListsAction()).ok).toBe(true);
    expect(statusOn("stage", "out_for_pickup", await st())).toBe(true);
    expect(shownStatuses("order", await st())).toEqual([...ORDER_STATUSES]);
  });

  it("the Admin screens read the lists", () => {
    expect(readFileSync("src/app/admin/(app)/orders/page.tsx", "utf8")).toContain('shownStatuses("order"');
    expect(readFileSync("src/app/admin/(app)/units/page.tsx", "utf8")).toContain('shownStatuses("unit"');
    expect(readFileSync("src/app/admin/deliveries/page.tsx", "utf8")).toContain("stagesOff");
    expect(readFileSync("src/app/admin/deliveries/actions.ts", "utf8")).toContain('statusOn("stage"');
    expect(readFileSync("src/app/admin/(app)/owner-settings/statuses/StatusListsEditor.tsx", "utf8")).toContain("Undo the Last Change");
  });
});

describe("Item 44: a turned-off status chosen by an older link", () => {
  it("stays in the Orders filter so the filter shows what is chosen", () => {
    const page = require("node:fs").readFileSync("src/app/admin/(app)/orders/page.tsx", "utf8") as string;
    expect(page).toContain("sp.status && sp.status in STATUS_LABEL ? [sp.status] : []");
  });
});
