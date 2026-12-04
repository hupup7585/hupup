import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* New plan CR-2-9 + EA-12 (approved Dec 3, 2026): kinds of driver problems, an office list, injury words Owner only
   (problemTypesOn, Off). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { kindOfNote, openProblems, problemKindOf, withKind } from "@/lib/problem-kinds";

const NOW = new Date("2027-05-04T16:00:00Z");

describe("CR-2-9 problem kinds", () => {
  it("Off by default; kinds are fixed", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).problemTypesOn).toBe(false);
    expect(problemKindOf("not_ready")).toBe("not_ready");
    expect(problemKindOf("toString")).toBeNull();
    expect(withKind("not_ready", "chairs still out")).toBe("Not ready for pickup: chairs still out");
    expect(kindOfNote("Not ready for pickup: chairs still out")).toBe("not_ready");
    expect(kindOfNote("no one home")).toBeNull();
  });
  it("lists open problems; a stop that moved on drops off; injury words only for the Owner", async () => {
    const at = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
    await db.insert(schema.deliveryEvents).values([
      { orderId: 1, stop: "pickup", stage: "problem", note: "Not ready for pickup: tables still set up", at: at(2) },
      { orderId: 2, stop: "delivery", stage: "problem", note: "Injury: helper cut a hand", at: at(3) },
      { orderId: 3, stop: "delivery", stage: "problem", note: "Item damaged: blower", at: at(5) },
      { orderId: 3, stop: "delivery", stage: "delivered", note: null, at: at(4) },
      { orderId: 4, stop: "pickup", stage: "problem", note: "old one", at: at(24 * 9) },
    ] as never);
    const owner = await openProblems("owner", NOW);
    expect(owner.map((p) => [p.orderId, p.kind])).toEqual([[1, "not_ready"], [2, "injury"]]);
    expect(owner[1].note).toMatch(/cut a hand/);
    const sec = await openProblems("secretary", NOW);
    expect(sec[1].note).toBeNull();
    expect(JSON.stringify(sec)).not.toMatch(/cut a hand/);
  });
  it("the stop asks the kind only while the switch is on; the list is for the office", () => {
    const page = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    expect(page).toMatch(/problemKinds=\{problemTypesOn \?/);
    expect(page).toMatch(/problemTypesOn && staff\.role !== "delivery"/);
    expect(readFileSync("src/app/admin/deliveries/actions.ts", "utf8")).toMatch(/PK\.problemTypesOn\(/);
  });
});
