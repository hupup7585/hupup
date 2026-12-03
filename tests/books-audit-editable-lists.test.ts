import { describe, expect, it, vi } from "vitest";

/* Books deep audit (Dec 3, 2026; new plan rule R1): the chargeback proof checklist and the equipment conditions are
   Owner-edited lists in Books Options; empty keeps today's lists; saved ticks and conditions are kept. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { labelKey, parseLabelList } from "@/lib/books-list-parse";
import { EVIDENCE, evidenceList, saveCase } from "@/lib/books-chargeback-cases";
import { CONDITIONS, conditionList, setEquipmentDetails } from "@/lib/books-equipment";
import { addChargeback } from "@/lib/books-chargebacks";

describe("Books audit: editable Books lists", () => {
  it("the list reader: trims, drops repeats, refuses long lines, card numbers and too many lines", () => {
    expect(parseLabelList(" Good \n\ngood\nFair  Enough")).toEqual({ list: ["Good", "Fair Enough"], error: null });
    expect(parseLabelList("x".repeat(81)).error).toMatch(/80 letters/);
    expect(parseLabelList("4111 1111 1111 1111").error).toMatch(/card or account number/);
    expect(parseLabelList(Array.from({ length: 21 }, (_, i) => `Line ${i}`).join("\n")).error).toMatch(/Up to 20/);
    expect(labelKey("Police Report (If Any)")).toBe("x_police_report_if_any");
  });

  it("chargeback proofs: today's six when empty; own list keeps matching ticks", async () => {
    expect((await evidenceList()).map(([k]) => k)).toEqual(EVIDENCE.map(([k]) => k));
    const cb = await addChargeback({ provider: "sola", amountCents: 5000, disputeDate: "2026-11-01" }, null);
    await saveCase({ chargebackId: cb.id, have: ["agreement", "photos"] }, null);
    await saveSetting("booksChargebackEvidence", "signed rental agreement\nPolice Report (If Any)");
    expect(await evidenceList()).toEqual([["agreement", "signed rental agreement"], ["x_police_report_if_any", "Police Report (If Any)"]]);
    const k = await saveCase({ chargebackId: cb.id, have: ["agreement", "x_police_report_if_any", "photos"] }, null);
    expect(k.have).toEqual(["agreement", "x_police_report_if_any"]); // photos is no longer on the list
  });

  it("equipment conditions: today's five when empty; own list; a saved condition stays allowed", async () => {
    expect(await conditionList()).toEqual([...CONDITIONS]);
    const [q] = await db.insert(schema.bookEquipment).values({ name: "Castle", purchaseDate: "2026-01-02", costCents: 200000, quantity: 1 } as never).returning();
    await setEquipmentDetails(q.id, { condition: "Fair" }, null);
    await saveSetting("booksEquipmentConditions", "Like New\nUsed");
    expect(await conditionList()).toEqual(["Like New", "Used"]);
    await expect(setEquipmentDetails(q.id, { condition: "Good" }, null)).rejects.toThrow(/from the list/);
    await setEquipmentDetails(q.id, { condition: "Fair", serial: "A1" }, null); // kept as saved
    await setEquipmentDetails(q.id, { condition: "Used" }, null);
    expect((await db.select().from(schema.bookEquipment))[0].condition).toBe("Used");
  });
});
